#!/usr/bin/env node
// harness-bootstrap · scaffold — install or upgrade a harness in a target repository from an
// approved plan (see schemas/plan.schema.json and references/workflow-*.md).
//
//   node scripts/scaffold.mjs --plan <plan.json> [--root <dir>] [--dry-run] [--json]
//                             [--no-baseline] [--no-git-hooks] [--migrate-legacy]
//   node scripts/scaffold.mjs --upgrade [--root <dir>] [--add-new-rules] [--dry-run] [--json]
//
// Guarantees: never overwrites a project-owned file (only engine-managed files are replaced);
// --dry-run writes nothing and lists every operation; a legacy harness/ directory is moved, never
// deleted; the initial findings baseline is recorded so only new findings fail.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readText, readJson, exists, isDir, sha256, today, isGitRepo, git, estimateTokens, isMainModule } from "../engine/lib/util.mjs";
import { TIERS, ARCHETYPES, ARCHETYPE_GROUPS, loadContext, BUILTIN_ALIASES, evalWhen, factsFromConfig, tierRank } from "../engine/lib/config.mjs";
import { parseRules, validateRules, ID_RE, LEVELS } from "../engine/lib/rules.mjs";
import { defaultPathPolicy, defaultCommandPolicy, upgradeCommandPolicy } from "../engine/lib/policy.mjs";
import { AGENT_IDS } from "../engine/lib/agents.mjs";
import { upsertBlock } from "../engine/lib/sync.mjs";
import { ROLES, SKILL_STORE, buildEntry } from "../engine/lib/skillset.mjs";
import { startLook } from "../engine/lib/look.mjs";
import { resolveSkillset, installCommand } from "./skillset.mjs";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = path.join(SKILL_ROOT, "engine");
const PACKS = path.join(SKILL_ROOT, "packs");
const TEMPLATES = path.join(SKILL_ROOT, "templates");
const VERSION = (readText(path.join(ENGINE, "VERSION")) || "0.0.0").trim();
const PACK_ORDER = ["core", "security", "backend", "domain-invariants", "frontend", "mobile", "infra", "data-ml", "ai-llm", "library-cli", "embedded", "compliance"];
const MANAGED_DIRS = ["bin", "lib", "guards/core", "evals/core"];
const FLAG_KEYS = ["sql", "multiTenant", "pii", "money", "concurrency", "llm", "auth", "events", "publicApi", "compliance"];
const AUTH_KINDS = ["none", "oidc", "jwt", "session", "apikey", "mtls"];
const HASH_BEGIN = "# harness:begin (managed by harness-bootstrap)";
const HASH_END = "# harness:end";

// ── args ───────────────────────────────────────────────────────────────────────────────────────
function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const key = eq === -1 ? a.slice(2) : a.slice(2, eq);
    if (eq !== -1) out[key] = a.slice(eq + 1);
    else if (["plan", "root"].includes(key) && argv[i + 1] && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}

// ── template rendering ─────────────────────────────────────────────────────────────────────────
const get = (obj, key) => key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** `{{a.b}}` placeholders (not `${{ }}`) and `<!-- harness:if EXPR -->` / `# harness:if EXPR` blocks. */
export function render(text, data, facts) {
  const out = [];
  const stack = [true];
  for (const line of String(text).split("\n")) {
    const open = /^\s*(?:<!--|#)\s*harness:if\s+(.+?)\s*(?:-->)?\s*$/.exec(line);
    if (open) {
      stack.push(stack[stack.length - 1] && evalWhen(open[1], facts));
      continue;
    }
    if (/^\s*(?:<!--|#)\s*harness:endif\s*(?:-->)?\s*$/.test(line)) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (stack[stack.length - 1]) out.push(line);
  }
  return out.join("\n").replace(/(?<!\$)\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const v = get(data, key);
    if (v == null) return `TODO(harness): ${key}`;
    return Array.isArray(v) ? v.join(", ") : String(v);
  });
}

// ── plan ───────────────────────────────────────────────────────────────────────────────────────
export function normalizePlan(raw) {
  const errors = [];
  const plan = JSON.parse(JSON.stringify(raw || {}));
  const p = (plan.project ||= {});
  if (!p.name || !/^[a-z0-9][a-z0-9._-]*$/i.test(p.name)) errors.push("project.name is required (letters, digits, . _ -)");
  p.summary = p.summary || "";
  p.tier = p.tier || "commercial";
  if (!TIERS.includes(p.tier)) errors.push(`project.tier must be one of ${TIERS.join(", ")}`);
  p.languages = { code: "en", docs: "en", conversation: "en", ...(p.languages || {}) };
  plan.mode = plan.mode || "greenfield";
  if (!["greenfield", "brownfield"].includes(plan.mode)) errors.push('mode must be "greenfield" or "brownfield" (use --upgrade for upgrades)');

  plan.components = (plan.components || []).map((c) => ({ ...c, path: String(c.path || ".").replace(/^\.\/+/, "").replace(/\/+$/, "") || "." }));
  const names = new Set();
  for (const c of plan.components) {
    if (!c.name || !/^[a-z0-9][a-z0-9-]*$/.test(c.name)) errors.push(`component name "${c.name}" must be kebab-case`);
    if (names.has(c.name)) errors.push(`duplicate component "${c.name}"`);
    names.add(c.name);
    if (!ARCHETYPES.includes(c.archetype)) errors.push(`component ${c.name}: archetype "${c.archetype}" is not one of ${ARCHETYPES.join(", ")}`);
    c.stack = (c.stack || []).map((s) => String(s).toLowerCase());
    c.packageNames = c.packageNames || [];
    c.dependsOn = c.dependsOn || [];
    c.commands = c.commands || {};
  }
  for (const c of plan.components) for (const d of c.dependsOn) if (!names.has(d)) errors.push(`component ${c.name}: dependsOn "${d}" is not a component`);
  if (!plan.components.length && plan.mode === "brownfield") errors.push("brownfield plans need at least one component (from scripts/detect.mjs)");

  const f = (plan.flags ||= {});
  for (const k of Object.keys(f)) if (!FLAG_KEYS.includes(k)) errors.push(`unknown flag "${k}" (known: ${FLAG_KEYS.join(", ")})`);
  f.auth = String(f.auth || "none").toLowerCase();
  if (!AUTH_KINDS.includes(f.auth)) errors.push(`flags.auth must be one of ${AUTH_KINDS.join(", ")}`);
  f.compliance = (f.compliance || []).map((x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, ""));

  plan.agents = { enabled: ["claude", "codex", "cursor", "copilot", "gemini"], ...(plan.agents || {}) };
  for (const a of plan.agents.enabled) if (!AGENT_IDS.includes(a)) errors.push(`unknown agent "${a}" (known: ${AGENT_IDS.join(", ")})`);
  plan.ci = { provider: "auto", sarif: false, nodeVersion: 22, timeoutMinutes: 30, ...(plan.ci || {}) };
  plan.rules = { include: [], exclude: [], custom: [], ...(plan.rules || {}) };
  plan.guards = { enable: [], disable: [], exclude: [], options: {}, ...(plan.guards || {}) };
  plan.skills = { exclude: [], ...(plan.skills || {}) };
  plan.skillset = { skills: {}, declined: {}, ...(plan.skillset || {}) };
  for (const s of resolveSkillset(plan)) {
    const at = `skillset.skills.${s.name}`;
    if (!ROLES.includes(s.role)) errors.push(`${at}: role must be one of ${ROLES.join(", ")}`);
    for (const k of ["source", "why", "loadWhen"]) if (!s[k]) errors.push(`${at}: "${k}" is required (it is not in packs/skillset.json)`);
    if (!s.commit) errors.push(`${at}: "commit" is required: pin the exact commit the user is approving`);
    if (!s.appliesTo?.length) errors.push(`${at}: "appliesTo" is required (e.g. ["@component:web"])`);
    if (plan.skillset.declined[s.name]) errors.push(`${at}: both adopted and declined`);
  }
  errors.push(...visualErrors(plan));
  plan.hooks = { stopGate: p.tier === "critical" ? "block" : "warn", ...(plan.hooks || {}) };
  plan.baseline = plan.baseline ?? plan.mode === "brownfield";
  plan.gitHooks = plan.gitHooks ?? true;
  return { plan, errors };
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * A new product with a screen needs a visual decision somebody can look at. A mood ("calm, trustworthy")
 * leaves every real choice to the default, which is how interfaces end up generic.
 */
function visualErrors(plan) {
  const ui = plan.components.filter((c) => ARCHETYPE_GROUPS.ui.includes(c.archetype));
  const ux = plan.ux || {};
  const concept = ux.concept;
  const errors = [];
  if (concept) {
    const colors = Object.entries(concept.palette || {});
    for (const [name, v] of colors) if (!HEX.test(v)) errors.push(`ux.concept.palette.${name}: "${v}" is not a hex color`);
    if (colors.length < 4) errors.push("ux.concept.palette: name at least 4 colors with hex values");
    for (const k of ["type", "layout", "signature"]) if (!String(concept[k] || "").trim()) errors.push(`ux.concept.${k} is required`);
  }
  if (!ui.length || plan.mode !== "greenfield") return errors;
  if (!ux.system && !concept) errors.push("ux.concept is required for a new product with a UI: palette (hex), type, layout and signature — or ux.system with the design system it already has (references/ux-direction.md)");
  if (!ux.kit?.length) errors.push('ux.kit is required for a new product with a UI: the component kit chosen with the user, or "own components: <why>" (scripts/skillset.mjs lists the options)');
  return errors;
}

function configFromPlan(plan, enabledGuards, extraExcludes) {
  const steps = ["check", "guard", "eval"];
  const fast = ["check", "guard"];
  const has = (k) => plan.components.some((c) => c.commands?.[k]);
  for (const k of ["format", "lint", "typecheck"]) if (has(k)) steps.push(k), fast.push(k);
  for (const k of ["test", "build"]) if (has(k)) steps.push(k);
  if (!plan.components.length) steps.push("lint", "typecheck", "test", "build"), fast.push("lint", "typecheck");
  if (plan.components.some((c) => ARCHETYPE_GROUPS.ui.includes(c.archetype))) steps.push("look");
  return {
    version: 1,
    project: plan.project,
    components: plan.components.map(({ name, path: p, archetype, stack, packageNames, dependsOn, commands, layers, importAliases, moduleRoot, moduleRoots }) => ({ name, path: p, archetype, stack, packageNames, dependsOn, commands, ...(layers ? { layers } : {}), ...(importAliases ? { importAliases } : {}), ...(moduleRoot ? { moduleRoot } : {}), ...(moduleRoots ? { moduleRoots } : {}) })),
    aliases: aliasesFor(plan),
    flags: plan.flags,
    rules: { dirs: ["harness/rules"], budgetTokens: 1500 },
    guards: { enabled: enabledGuards, disabled: [], exclude: [...(plan.guards.exclude || []), ...extraExcludes], options: plan.guards.options || {} },
    verify: plan.verify || { steps, fast, timeoutSec: 1800 },
    agents: { enabled: plan.agents.enabled, entry: "AGENTS.md", entryBudgetTokens: plan.agents.entryBudgetTokens || 1200, scopedRules: true },
    hooks: { injectRules: true, postEditGuards: true, stopGate: plan.hooks.stopGate },
    state: { progress: "docs/PROGRESS.md", plans: "docs/plans" },
  };
}

function aliasesFor(plan) {
  const aliases = { ...(plan.aliases || {}) };
  const llmComps = plan.components.filter((c) => c.stack.includes("llm"));
  if (!aliases["@llm"] && llmComps.length) aliases["@llm"] = [...BUILTIN_ALIASES["@llm"], ...llmComps.map((c) => (c.path === "." ? "**" : `${c.path}/**`))];
  return aliases;
}

// ── selection ──────────────────────────────────────────────────────────────────────────────────
function packFiles() {
  const all = fs.readdirSync(path.join(PACKS, "rules")).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));
  return [...PACK_ORDER.filter((p) => all.includes(p)), ...all.filter((p) => !PACK_ORDER.includes(p)).sort()];
}

/** Split a pack into preamble, section headings and rule blocks (verbatim text). */
function splitPack(text) {
  const items = [];
  let pre = [];
  let cur = null;
  for (const line of text.split("\n")) {
    if (/^### /.test(line)) {
      if (cur) items.push(cur);
      cur = { kind: "rule", lines: [line] };
    } else if (/^## /.test(line)) {
      if (cur) items.push(cur);
      cur = null;
      items.push({ kind: "section", lines: [line] });
    } else if (cur) cur.lines.push(line);
    else if (items.length) items[items.length - 1].lines.push(line);
    else pre.push(line);
  }
  if (cur) items.push(cur);
  return { preamble: pre.join("\n").trim(), items };
}

const stripPackFields = (block) => block.split("\n").filter((l) => !/^- (tier|when):/.test(l)).join("\n").replace(/\s+$/, "");

export function selectRules(facts, tier, include = [], exclude = []) {
  const inc = new Set(include);
  const exc = new Set(exclude);
  const out = [];
  for (const pack of packFiles()) {
    const text = readText(path.join(PACKS, "rules", `${pack}.md`));
    const { preamble, items } = splitPack(text);
    const chosen = [];
    let section = null;
    for (const it of items) {
      if (it.kind === "section") {
        section = it.lines[0];
        continue;
      }
      const block = it.lines.join("\n");
      const r = parseRules(block, pack).rules[0];
      if (!r) continue;
      const active = (tierRank(r.tier || "mvp") <= tierRank(tier) && evalWhen(r.when, facts)) || inc.has(r.id);
      if (!active || exc.has(r.id)) continue;
      chosen.push({ id: r.id, level: r.level, section, block: stripPackFields(block), verify: r.verify, pack });
    }
    if (chosen.length) out.push({ pack, preamble, rules: chosen });
  }
  return out;
}

function renderPackFile(sel) {
  const L = [sel.preamble, ""];
  let section = null;
  for (const r of sel.rules) {
    if (r.section && r.section !== section) {
      section = r.section;
      L.push(section, "");
    }
    L.push(r.block, "");
  }
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

function renderCustomRules(custom) {
  const L = ["# Project rules", "", "Rules specific to this product (business invariants, local conventions). Format: `harness/README.md` (\"Rule format\"); scaffold new ones with `node harness/bin/harness.mjs new rule <PREFIX>`.", ""];
  for (const r of custom) {
    L.push(`### ${r.id} · ${(r.level || "MUST").toUpperCase()} · ${r.title}`);
    L.push(`- scope: ${[].concat(r.scope || "@all").join(", ")}`);
    L.push(`- verify: ${[].concat(r.verify || "review").join(", ")}`);
    if (r.refs) L.push(`- refs: ${[].concat(r.refs).join("; ")}`);
    if (r.origin) L.push(`- origin: ${r.origin}`);
    if (r.tags) L.push(`- tags: ${[].concat(r.tags).join(", ")}`);
    L.push("", String(r.body || "").trim(), "");
  }
  return L.join("\n").trimEnd() + "\n";
}

function selectSkills(facts, tier, rulesSel, exclude) {
  const manifest = readJson(path.join(PACKS, "skills/manifest.json"), { skills: [] });
  const referenced = new Set(rulesSel.flatMap((p) => p.rules.flatMap((r) => r.verify.filter((v) => v.startsWith("skill:")).map((v) => v.slice(6)))));
  return manifest.skills.filter((s) => !exclude.includes(s.name) && ((tierRank(s.tier || "mvp") <= tierRank(tier) && evalWhen(s.when, facts)) || referenced.has(s.name)));
}

function selectGuards(facts, tier, rulesSel, enable, disable) {
  const manifest = readJson(path.join(PACKS, "guards.json"), { guards: {} }).guards;
  const ids = Object.entries(manifest).filter(([, g]) => tierRank(g.tier || "mvp") <= tierRank(tier) && evalWhen(g.when, facts)).map(([id]) => id);
  // a selected rule that is verified by a guard needs that guard
  const referenced = rulesSel.flatMap((p) => p.rules.flatMap((r) => r.verify.filter((v) => v.startsWith("guard:")).map((v) => v.slice(6)))).filter((g) => manifest[g]);
  return [...new Set([...ids, ...referenced, ...enable])].filter((g) => !disable.includes(g)).sort();
}

// ── writer ─────────────────────────────────────────────────────────────────────────────────────
class Writer {
  constructor(root, dry) {
    this.root = root;
    this.dry = dry;
    this.ops = [];
  }
  abs(rel) {
    return path.join(this.root, rel);
  }
  /** policy: create (never overwrite) | managed (engine-owned, replace) | force (scaffold-owned state) */
  file(rel, content, { policy = "create", mode } = {}) {
    const abs = this.abs(rel);
    const cur = exists(abs) ? fs.readFileSync(abs) : null;
    const next = Buffer.isBuffer(content) ? content : Buffer.from(content);
    if (cur && policy === "create") return this.ops.push({ op: "kept", path: rel, note: "exists — project-owned, not overwritten" });
    if (cur && cur.equals(next)) return this.ops.push({ op: "unchanged", path: rel });
    this.ops.push({ op: cur ? "update" : "create", path: rel });
    if (this.dry) return;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, next);
    if (mode) fs.chmodSync(abs, mode);
  }
  block(rel, block, opts) {
    const abs = this.abs(rel);
    const cur = readText(abs);
    const next = upsertBlock(cur || "", block, opts);
    if (cur === next) return this.ops.push({ op: "unchanged", path: rel });
    this.ops.push({ op: cur == null ? "create" : "update", path: rel, note: "managed block" });
    if (!this.dry) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, next);
    }
  }
  remove(rel, note) {
    this.ops.push({ op: "remove", path: rel, note });
    if (!this.dry) fs.rmSync(this.abs(rel), { force: true });
  }
  move(fromRel, toRel) {
    this.ops.push({ op: "move", path: fromRel, note: `→ ${toRel}` });
    if (this.dry) return;
    fs.mkdirSync(path.dirname(this.abs(toRel)), { recursive: true });
    fs.renameSync(this.abs(fromRel), this.abs(toRel));
  }
  note(text) {
    this.ops.push({ op: "note", path: "", note: text });
  }
}

function walkRel(dir, prefix = "") {
  const out = [];
  if (!isDir(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".DS_Store") continue;
    const r = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkRel(path.join(dir, e.name), r));
    else if (e.isFile()) out.push(r);
  }
  return out.sort();
}

function copyEngine(w, { prune }) {
  for (const d of MANAGED_DIRS) {
    const src = path.join(ENGINE, d);
    const files = walkRel(src);
    for (const f of files) {
      const mode = d === "bin" ? 0o755 : undefined;
      w.file(`harness/${d}/${f}`, fs.readFileSync(path.join(src, f)), { policy: "managed", mode });
    }
    if (prune) {
      const keep = new Set(files);
      for (const f of walkRel(w.abs(`harness/${d}`))) if (!keep.has(f)) w.remove(`harness/${d}/${f}`, "no longer part of the engine");
    }
  }
  w.file("harness/VERSION", VERSION + "\n", { policy: "managed" });
}

// ── docs data ──────────────────────────────────────────────────────────────────────────────────
const mmId = (s) => s.replace(/[^A-Za-z0-9_]/g, "_");
function docsData(plan, extra) {
  const comps = plan.components;
  const answers = plan.brief?.answers || [];
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  return {
    project: plan.project,
    mode: plan.mode,
    date: today(),
    version: VERSION,
    brief: {
      answersTable: answers.length ? answers.map((a) => `| \`${esc(a.id)}\` | ${esc(a.question)} | ${esc(a.answer)} | ${esc(a.origin || "user")} |`).join("\n") : "| TODO(harness) | run the interview (references/interview.md) | | |",
      scopeIn: plan.brief?.scopeIn || (plan.mode === "brownfield" ? "existing product (brownfield adoption)" : null),
      scopeOut: plan.brief?.scopeOut || null,
      invariants: plan.brief?.invariants || (plan.rules.custom.length ? plan.rules.custom.map((r) => r.id).join(", ") : null),
      components: comps.map((c) => `${c.name} (${c.archetype})`).join(", ") || "none yet",
      flags: Object.entries(plan.flags).filter(([, v]) => v && v !== "none" && !(Array.isArray(v) && !v.length)).map(([k, v]) => (v === true ? k : `${k}=${[].concat(v).join("/")}`)).join(", ") || "none",
      agents: plan.agents.enabled.join(", "),
      approvedBy: plan.brief?.approvedBy || null,
    },
    architecture: {
      componentsTable: comps.length ? comps.map((c) => `| \`${c.name}\` | \`${c.path}\` | ${c.archetype} | ${c.stack.join(", ") || "-"} | ${c.dependsOn.join(", ") || "—"} |`).join("\n") : "| TODO(harness) | | | | |",
      mermaid: comps.length ? [...comps.map((c) => `  ${mmId(c.name)}["${c.name}<br/>${c.archetype}"]`), ...comps.flatMap((c) => c.dependsOn.map((d) => `  ${mmId(c.name)} --> ${mmId(d)}`))].join("\n") : "  TODO_harness[components]",
      layers: comps.filter((c) => c.layers?.length).map((c) => `\n### Layers — ${c.name}\n\n| Layer | Path | May import |\n| :--- | :--- | :--- |\n${c.layers.map((l) => `| ${l.name} | \`${c.path === "." ? "" : c.path + "/"}${l.path}\` | ${(l.mayImport || []).join(", ") || "—"} |`).join("\n")}`).join("\n"),
    },
    progress: {
      verify: "not run yet — run `node harness/bin/harness.mjs verify`",
      open: extra.open || "none",
      next: plan.progress?.next || (plan.mode === "brownfield" ? "Run `node harness/bin/harness.mjs doctor`; then pick the noisiest guard in `guard --all-findings` and burn down its baseline (skill harness-evolve)." : "Create the first plan (`node harness/bin/harness.mjs new plan walking-skeleton`) from the v1 scope in docs/PROJECT-BRIEF.md."),
    },
    roadmap: {
      next: (plan.roadmap?.next || []).map((x) => `- ${x}`).join("\n") || "- ",
      debt: plan.mode === "brownfield" ? "- Burn down `harness/baseline.json` (pre-existing guard findings)." : "- ",
    },
    adr: { deciders: plan.brief?.approvedBy || "TODO(harness): names or roles", agents: plan.agents.enabled.join(", "), followUps: plan.mode === "brownfield" ? "burn down the findings baseline; fill TODO(harness) sections of docs/ARCHITECTURE.md" : "write the ADRs listed in the brief's derived plan", file: extra.adrFile },
  };
}

// ── CI ─────────────────────────────────────────────────────────────────────────────────────────
function ciData(root, plan, pins) {
  const pin = (k) => `${pins[k].sha} # ${pins[k].version}`;
  const steps = [];
  const install = [];
  const glInstall = [];
  const at = (p, f) => path.join(root, p === "." ? "" : p, f);
  const stacks = new Set(plan.components.flatMap((c) => c.stack));
  const nodeRoots = new Set();
  for (const c of plan.components) if (exists(at(c.path, "package.json"))) nodeRoots.add(exists(at(".", "package.json")) && (exists(at(".", "pnpm-workspace.yaml")) || readJson(at(".", "package.json"), {})?.workspaces) ? "." : c.path);
  if (exists(at(".", "pnpm-lock.yaml"))) steps.push(`      - uses: pnpm/action-setup@${pin("pnpm/action-setup")}`);
  if (exists(at(".", "bun.lock")) || exists(at(".", "bun.lockb"))) steps.push(`      - uses: oven-sh/setup-bun@${pin("oven-sh/setup-bun")}`);
  for (const r of nodeRoots) {
    const cd = r === "." ? "" : ` --prefix ${r}`;
    const cmd = exists(at(r, "pnpm-lock.yaml")) || exists(at(".", "pnpm-lock.yaml")) ? `pnpm install --frozen-lockfile${r === "." ? "" : ` --dir ${r}`}` : exists(at(r, "yarn.lock")) ? `yarn install --immutable${r === "." ? "" : ` --cwd ${r}`}` : exists(at(r, "bun.lock")) || exists(at(r, "bun.lockb")) ? `bun install --frozen-lockfile${r === "." ? "" : ` --cwd ${r}`}` : exists(at(r, "package-lock.json")) ? `npm ci${cd}` : `npm install${cd}`;
    install.push(cmd);
  }
  const py = plan.components.filter((c) => c.stack.includes("python"));
  if (py.length) {
    const ver = exists(at(".", ".python-version")) ? "python-version-file: .python-version" : 'python-version: "3.13"';
    steps.push(`      - uses: actions/setup-python@${pin("actions/setup-python")}\n        with:\n          ${ver}`);
    if (py.some((c) => exists(at(c.path, "uv.lock")) || exists(at(".", "uv.lock")))) steps.push(`      - uses: astral-sh/setup-uv@${pin("astral-sh/setup-uv")}`);
    for (const c of py) {
      const cd = c.path === "." ? "" : `cd ${c.path} && `;
      if (exists(at(c.path, "uv.lock")) || exists(at(".", "uv.lock"))) install.push(`${cd}uv sync --frozen`);
      else if (exists(at(c.path, "poetry.lock"))) install.push(`${cd}pipx install poetry && poetry install --no-interaction`);
      else if (exists(at(c.path, "requirements.txt"))) install.push(`${cd}python -m pip install -r requirements.txt`);
      else if (exists(at(c.path, "pyproject.toml"))) install.push(`${cd}python -m pip install -e .`);
    }
  }
  const go = plan.components.filter((c) => c.stack.includes("go"));
  if (go.length) steps.push(`      - uses: actions/setup-go@${pin("actions/setup-go")}\n        with:\n          go-version-file: ${go[0].path === "." ? "" : go[0].path + "/"}go.mod`);
  if (stacks.has("java") || stacks.has("kotlin")) steps.push(`      - uses: actions/setup-java@${pin("actions/setup-java")}\n        with:\n          distribution: temurin\n          java-version: "21"`);
  if (stacks.has("csharp")) steps.push(`      - uses: actions/setup-dotnet@${pin("actions/setup-dotnet")}\n        with:\n          ${exists(at(".", "global.json")) ? "global-json-file: global.json" : 'dotnet-version: "10.0.x"'}`);
  for (const lang of ["ruby", "php", "dart", "elixir", "swift"]) if (stacks.has(lang)) steps.push(`      # TODO(harness): set up the ${lang} toolchain here (pin the action to a commit SHA)`);
  const installYaml = install.length ? `      - name: Install dependencies\n        run: |\n${install.map((c) => `          ${c}`).join("\n")}` : "";
  for (const c of install) glInstall.push(`    - ${c}`);
  return {
    defaultBranch: plan.ci.defaultBranch || "main",
    nodeVersion: plan.ci.nodeVersion,
    timeoutMinutes: plan.ci.timeoutMinutes,
    setup: steps.join("\n"),
    install: installYaml,
    gitlabInstall: glInstall.length ? glInstall.join("\n") : "    - echo \"no dependency install configured\"",
    sarif: plan.ci.sarif ? render(readText(path.join(TEMPLATES, "ci/github-sarif.yml")), { pins: { uploadSarif: pin("github/codeql-action/upload-sarif") } }, {}) : "",
    jobPermissions: plan.ci.sarif ? "    permissions:\n      contents: read\n      security-events: write" : "",
  };
}

function writeCi(w, root, plan) {
  let provider = plan.ci.provider;
  if (provider === "auto") provider = exists(path.join(root, ".gitlab-ci.yml")) ? "gitlab" : "github";
  if (provider === "none") return w.note("CI not generated (ci.provider = none): CI is the source of truth for enforcement — add the `verify` job to your pipeline.");
  const pins = readJson(path.join(TEMPLATES, "ci/pins.json"), {});
  const data = { ci: ciData(root, plan, pins), pins: { checkout: `${pins["actions/checkout"].sha} # ${pins["actions/checkout"].version}`, setupNode: `${pins["actions/setup-node"].sha} # ${pins["actions/setup-node"].version}` } };
  if (provider === "github") {
    let text = render(readText(path.join(TEMPLATES, "ci/github-actions.yml")), data, {});
    text = text.replace(/\n{2,}(\s+- (?:name|uses))/g, "\n$1").replace(/\n{3,}/g, "\n\n");
    if (data.ci.jobPermissions) text = text.replace("    timeout-minutes:", `${data.ci.jobPermissions}\n    timeout-minutes:`);
    const existed = exists(path.join(root, ".github/workflows/harness.yml"));
    w.file(".github/workflows/harness.yml", text.trimEnd() + "\n");
    if (existed) w.note(".github/workflows/harness.yml already existed and was kept: make sure it runs `node harness/bin/harness.mjs verify --ci` (compare with templates/ci/github-actions.yml).");
    w.note("Make the `verify` check required in branch protection / rulesets (CI is the only gate that cannot be skipped).");
  } else if (provider === "gitlab") {
    w.file("harness/ci/gitlab-ci.yml", render(readText(path.join(TEMPLATES, "ci/gitlab-ci.yml")), data, {}));
    w.note("GitLab: add `include: [{ local: harness/ci/gitlab-ci.yml }]` to .gitlab-ci.yml and make `harness:verify` required for merge requests.");
  } else w.note(`CI provider "${provider}" has no template: run \`node harness/bin/harness.mjs verify --ci\` with HARNESS_BASE set to the merge base.`);
}

// ── git hooks ──────────────────────────────────────────────────────────────────────────────────
function writeGitHooks(w, root, plan) {
  for (const h of ["pre-commit", "pre-push"]) w.file(`.githooks/${h}`, readText(path.join(TEMPLATES, "githooks", h)), { mode: 0o755 });
  if (!plan.gitHooks) return w.note("Git hooks written to .githooks/ but not activated (gitHooks: false). Each clone runs `node harness/bin/harness.mjs install-hooks`.");
  if (!isGitRepo(root)) return w.note("Not a git repository: after `git init`, run `node harness/bin/harness.mjs install-hooks`.");
  const current = git(root, ["config", "--get", "core.hooksPath"])?.trim();
  const managers = [[".husky", "husky"], ["lefthook.yml", "lefthook"], [".lefthook.yml", "lefthook"], [".pre-commit-config.yaml", "pre-commit"]].filter(([f]) => exists(path.join(root, f))).map(([, n]) => n);
  if ((current && current !== ".githooks") || managers.length) {
    return w.note(`Existing hook manager (${current || managers.join(", ")}): not replaced. Add \`node harness/bin/harness.mjs guard --staged\` to its pre-commit and \`node harness/bin/harness.mjs verify --fast --bail\` to its pre-push.`);
  }
  w.ops.push({ op: "config", path: ".git/config", note: "core.hooksPath = .githooks (per clone: `harness install-hooks`)" });
  if (!w.dry) git(root, ["config", "core.hooksPath", ".githooks"]);
}

// ── run the installed CLI ──────────────────────────────────────────────────────────────────────
function cli(root, argsList) {
  const res = spawnSync(process.execPath, [path.join(root, "harness/bin/harness.mjs"), ...argsList], { cwd: root, encoding: "utf8", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" }, maxBuffer: 64 * 1024 * 1024 });
  return { code: res.status, out: `${res.stdout || ""}${res.stderr || ""}`.trim() };
}

// ── install ────────────────────────────────────────────────────────────────────────────────────
export function install(root, rawPlan, opts = {}) {
  const { plan, errors } = normalizePlan(rawPlan);
  if (errors.length) return { ok: false, errors };
  const w = new Writer(root, Boolean(opts.dryRun));
  const harnessDir = path.join(root, "harness");
  const installed = exists(path.join(harnessDir, "VERSION")) || exists(path.join(harnessDir, "config.json"));
  if (installed) return { ok: false, errors: ["A harness is already installed here: use --upgrade (engine files and unedited default rules) or edit harness/config.json."] };
  const extraExcludes = [];
  if (isDir(harnessDir) && fs.readdirSync(harnessDir).some((f) => f !== ".legacy" && f !== ".DS_Store")) {
    if (!opts.migrateLegacy) return { ok: false, errors: ["harness/ exists without VERSION/config.json (hand-made or legacy harness). Re-run with --migrate-legacy to move its contents to harness/.legacy/<date>/ (nothing is deleted) and port its guards afterwards."] };
    const dest = `harness/.legacy/${today()}`;
    for (const f of fs.readdirSync(harnessDir)) if (f !== ".legacy" && f !== ".DS_Store") w.move(`harness/${f}`, `${dest}/${f}`);
    extraExcludes.push("harness/.legacy/**");
    w.note(`Legacy harness moved to ${dest}/: port its guards with \`harness new guard\` (skill harness-evolve), then delete the folder in a reviewed change.`);
  }

  const cfg0 = { components: plan.components, flags: plan.flags, project: plan.project };
  const facts = factsFromConfig(cfg0);
  const rulesSel = selectRules(facts, plan.project.tier, plan.rules.include, plan.rules.exclude);
  const skillsSel = selectSkills(facts, plan.project.tier, rulesSel, plan.skills.exclude);
  const guardsSel = selectGuards(facts, plan.project.tier, rulesSel, plan.guards.enable, plan.guards.disable);
  const config = configFromPlan(plan, guardsSel, extraExcludes);

  // custom rules must be valid and must not collide with pack IDs
  const packIds = new Set(rulesSel.flatMap((p) => p.rules.map((r) => r.id)));
  let customText = null;
  if (plan.rules.custom.length) {
    customText = renderCustomRules(plan.rules.custom);
    const parsed = parseRules(customText, "harness/rules/project.md");
    const v = validateRules(parsed.rules, { config }, {}, { pack: false });
    const errs = [...parsed.errors.map((e) => e.message || String(e)), ...v.errors.map((e) => e.message)].filter((m) => !/unknown scope alias/.test(m));
    for (const r of parsed.rules) if (packIds.has(r.id)) errs.push(`${r.id}: collides with a pack rule id`);
    if (errs.length) return { ok: false, errors: errs.map((e) => `rules.custom: ${e}`) };
  }

  // third-party skills: approved in the plan, installed by the agent, verified here
  const adopted = resolveSkillset(plan);
  const skillset = { version: 1, lock: "skills-lock.json", skills: {}, declined: plan.skillset.declined };
  const skillErrors = [];
  for (const s of adopted) {
    if (!exists(path.join(root, SKILL_STORE, s.name, "SKILL.md"))) {
      const how = `${s.name} is in the plan but not installed. With the user's approval, run in ${root}: ${installCommand(s)}`;
      if (w.dry) w.note(how);
      else skillErrors.push(how);
      continue;
    }
    try {
      const entry = buildEntry({ root, harnessDir, harnessRel: "harness", config }, s.name, { ...s, by: plan.brief?.approvedBy });
      if (entry.reviewed.commit && entry.reviewed.commit !== s.commit) skillErrors.push(`${s.name}: installed at ${entry.reviewed.commit}, but the plan approves ${s.commit}`);
      else if (s.hash && entry.reviewed.hash !== s.hash) skillErrors.push(`${s.name}: the installed content is not what was reviewed at ${s.commit.slice(0, 12)}. Remove ${SKILL_STORE}/${s.name} and install it again`);
      else if (!entry.reviewed.commit && !s.hash) skillErrors.push(`${s.name}: skills-lock.json does not say which commit is installed. Install it with: ${installCommand(s)}`);
      else {
        // no lock: the content is the reviewed one all the same, so its origin is known from the plan
        entry.source ||= s.source;
        entry.reviewed.commit ||= s.commit;
        skillset.skills[s.name] = entry;
      }
    } catch (e) {
      skillErrors.push(e.message);
    }
  }
  if (skillErrors.length) return { ok: false, errors: skillErrors };

  // pre-existing instruction files: kept, but their prose should become rules/skills (DOC-06)
  for (const f of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".cursorrules", ".windsurfrules", ".github/copilot-instructions.md", "CONVENTIONS.md", ".clinerules"]) {
    const t = readText(path.join(root, f));
    if (t && t.trim()) w.note(`${f} has existing instructions (~${Math.ceil(t.length / 4)} tokens), kept${/^(AGENTS|CLAUDE|GEMINI)\.md$/.test(f) ? " below the managed block" : ""}: migrate durable guidance into harness rules/skills/ADRs and trim it (DOC-06); \`harness check\` enforces the entry budget.`);
  }

  // 1. engine
  copyEngine(w, { prune: false });
  w.file("harness/README.md", render(readText(path.join(TEMPLATES, "harness-README.md")), { project: plan.project, version: VERSION }, facts), { policy: "managed" });
  // 2. config, policy
  w.file("harness/config.json", JSON.stringify(config, null, 2) + "\n");
  w.file("harness/policy/paths.json", JSON.stringify(defaultPathPolicy("harness", plan.project.tier), null, 2) + "\n");
  w.file("harness/policy/commands.json", JSON.stringify(defaultCommandPolicy(plan.project.tier), null, 2) + "\n");
  if (adopted.length || Object.keys(plan.skillset.declined).length) w.file("harness/skillset.json", JSON.stringify(skillset, null, 2) + "\n");
  // 3. rules
  const packState = { version: VERSION, tier: plan.project.tier, installedAt: new Date().toISOString(), rules: {}, skills: {} };
  for (const sel of rulesSel) {
    w.file(`harness/rules/${sel.pack}.md`, renderPackFile(sel));
    for (const r of sel.rules) packState.rules[r.id] = { pack: sel.pack, sha: sha256(r.block).slice(0, 16) };
  }
  if (customText) w.file("harness/rules/project.md", customText);
  // 4. skills
  const ux = uxData(plan, adopted);
  for (const s of skillsSel) {
    const src = path.join(PACKS, "skills", s.name);
    for (const f of walkRel(src)) {
      let content = fs.readFileSync(path.join(src, f), "utf8");
      if (s.template && f === "SKILL.md") content = render(content, { project: plan.project, ux }, facts);
      w.file(`harness/skills/${s.name}/${f}`, content);
      if (f === "SKILL.md") packState.skills[s.name] = { sha: sha256(content).slice(0, 16), template: Boolean(s.template) };
    }
  }
  // 5. docs
  const hadArchitecture = exists(path.join(root, "docs/ARCHITECTURE.md"));
  const adrDir = path.join(root, "docs/adr");
  const existingAdrs = isDir(adrDir) ? fs.readdirSync(adrDir).filter((f) => /^\d{4}-/.test(f)) : [];
  const already = existingAdrs.find((f) => /adopt-agent-harness/.test(f));
  const adrNum = String((existingAdrs.length ? Math.max(...existingAdrs.map((f) => parseInt(f.slice(0, 4), 10))) : 0) + 1).padStart(4, "0");
  const adrFile = already || `${adrNum}-adopt-agent-harness.md`;
  const data = docsData(plan, { adrFile, open: plan.mode === "brownfield" ? "pre-existing findings recorded in harness/baseline.json" : "none" });
  for (const [tpl, dest] of [["PROJECT-BRIEF.md", "docs/PROJECT-BRIEF.md"], ["ARCHITECTURE.md", "docs/ARCHITECTURE.md"], ["PROGRESS.md", "docs/PROGRESS.md"], ["ROADMAP.md", "docs/ROADMAP.md"]]) {
    let text = render(readText(path.join(TEMPLATES, "docs", tpl)), data, facts);
    if (tpl === "ARCHITECTURE.md") text = text.replace(/adr\/0001-adopt-agent-harness\.md/g, `adr/${adrFile}`).replace(/ADR-0001\]/, `ADR-${adrFile.slice(0, 4)}]`);
    w.file(dest, text);
  }
  if (!already) w.file(`docs/adr/${adrFile}`, render(readText(path.join(TEMPLATES, "docs/adr/0001-adopt-agent-harness.md")), data, facts).replace("# ADR-0001 ·", `# ADR-${adrNum} ·`));
  for (const d of ["docs/plans/active", "docs/plans/completed"]) if (!isDir(path.join(root, d))) w.file(`${d}/.gitkeep`, "");
  if (hadArchitecture) w.note("docs/ARCHITECTURE.md already existed and was kept: reconcile its component table with harness/config.json (DOC-03).");
  // 6. git hooks, CI, .gitignore
  writeGitHooks(w, root, plan);
  writeCi(w, root, plan);
  w.block(".gitignore", [HASH_BEGIN, "harness/state/.cache/", "harness-guards.sarif", HASH_END].join("\n"), { begin: HASH_BEGIN, end: HASH_END, position: "bottom" });
  w.file("harness/.packs.json", JSON.stringify(packState, null, 2) + "\n", { policy: "managed" });

  const result = {
    ok: true,
    dryRun: w.dry,
    root,
    version: VERSION,
    tier: plan.project.tier,
    mode: plan.mode,
    rules: { total: rulesSel.reduce((s, p) => s + p.rules.length, 0) + plan.rules.custom.length, byPack: Object.fromEntries(rulesSel.map((p) => [p.pack, p.rules.length])), byLevel: Object.fromEntries(LEVELS.map((l) => [l, rulesSel.reduce((s, p) => s + p.rules.filter((r) => r.level === l).length, 0)])), custom: plan.rules.custom.length },
    skills: skillsSel.map((s) => s.name),
    adopted: adopted.map((s) => ({ name: s.name, role: s.role, source: s.source, commit: s.commit })),
    guards: guardsSel,
    agents: plan.agents.enabled,
    ops: w.ops,
    post: {},
  };
  if (w.dry) return result;

  // 7. post-install: adapters, baseline, integrity
  const sync = cli(root, ["sync"]);
  result.post.sync = sync;
  // adoption does not ask anybody to look at every screen the project already had
  if (plan.mode === "brownfield") startLook(loadContext({ root, harnessDir }));
  if (plan.baseline) {
    const base = cli(root, ["guard", "--update-baseline", "--allow-growth"]);
    result.post.baseline = base;
    const b = readJson(path.join(root, "harness/baseline.json"), null);
    result.baseline = b ? b.total ?? Object.values(b.entries || {}).length : 0;
  }
  // Pre-existing instructions kept below the managed block can push AGENTS.md over budget. Like the
  // findings baseline, ratchet: start from today's size, never fail adoption on content the project owns.
  const cfgPath = path.join(root, "harness/config.json");
  const cfg = readJson(cfgPath, null);
  const entry = cfg?.agents?.entry || "AGENTS.md";
  const entryTokens = estimateTokens(readText(path.join(root, entry)) || "");
  const budget = cfg?.agents?.entryBudgetTokens || 1200;
  if (cfg && plan.mode === "brownfield" && entryTokens > budget) {
    cfg.agents.entryBudgetTokens = Math.ceil(entryTokens / 100) * 100;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");
    result.notes = [...(result.notes || []), `${entry} is ~${entryTokens} tokens with the pre-existing instructions kept below the managed block; agents.entryBudgetTokens was raised from ${budget} to ${cfg.agents.entryBudgetTokens} for adoption. Migrate that prose into rules/skills/ADRs (DOC-06), then lower the budget back to ${budget}.`];
  }
  const check = cli(root, ["check"]);
  result.post.check = check;
  result.ok = sync.code === 0 && check.code === 0 && (!result.post.baseline || result.post.baseline.code === 0);
  return result;
}

function conceptText(c) {
  if (!c) return "";
  const rows = [
    c.subject && `**Subject.** ${c.subject}`,
    `**Palette.** ${Object.entries(c.palette || {}).map(([n, v]) => `${n} \`${v}\``).join(" · ")}`,
    `**Type.** ${c.type}`,
    `**Layout.** ${c.layout}`,
    `**Signature.** ${c.signature}`,
    c.rejected && `**Rejected as generic.** ${c.rejected}`,
  ].filter(Boolean);
  return `\n\n${rows.join("\n\n")}`;
}

function uxData(plan, adopted = []) {
  const u = plan.ux || {};
  const load = [...adopted.map((s) => `**${s.name}** (${s.role}) — ${s.loadWhen}.${s.yields?.length ? ` Where it disagrees with ${s.yields.join(", ")}, follow it.` : ""}`), ...(u.loadBefore || [])];
  const list = (arr, fallback) => (Array.isArray(arr) && arr.length ? arr.map((x) => `- ${x}`).join("\n") : fallback);
  return {
    direction: u.direction || u.concept || u.system ? `${u.direction || (u.system ? `Design system: ${u.system}.` : "")}${conceptText(u.concept)}`.trim() : "TODO(harness): record the visual direction (references: the direction ADR). Until then, follow the company design system or the existing UI, and never ship default-template aesthetics.",
    adr: u.adr || "TODO(harness): docs/adr/NNNN-visual-direction.md (skill adr-writer)",
    tokens: u.tokens || "TODO(harness): path of the token source (CSS variables, Tailwind theme or DTCG JSON)",
    kit: list(u.kit, "- TODO(harness): list the UI kit components and their import paths (search the codebase before creating any component)."),
    loadBefore: list(load, "- No design skill adopted. Work through the visual plan in section 5 yourself: it is what a design skill would ask for."),
    antiSlop: list(u.antiSlop, [
      "- A page that could belong to any product: same palette, same cards, same hero (FE-CRAFT-01).",
      "- States that differ only by a small label: fill, shape or position should tell them apart (FE-CRAFT-02).",
      "- Everything the same size and weight; a phone column floating in an empty desktop page (FE-CRAFT-04).",
      "- Cards inside cards, or a card around things that are neither repeated nor actionable.",
      "- Lorem ipsum, \"John Doe\", round fake numbers (FE-CRAFT-03).",
      "- Proportional digits in prices, times and table columns (FE-CRAFT-05).",
      "- Native `alert`, `confirm` and unstyled date or select controls next to styled ones.",
      "- Motion without a reason: keep it for state changes, 150–300 ms, reduced-motion aware.",
    ].join("\n")),
  };
}

// ── upgrade ────────────────────────────────────────────────────────────────────────────────────
export function upgrade(root, opts = {}) {
  const w = new Writer(root, Boolean(opts.dryRun));
  const cfg = readJson(path.join(root, "harness/config.json"), null);
  if (!cfg) return { ok: false, errors: ["No harness/config.json: nothing to upgrade (use --plan to install)."] };
  const from = (readText(path.join(root, "harness/VERSION")) || "unknown").trim();
  copyEngine(w, { prune: true });
  w.file("harness/README.md", render(readText(path.join(TEMPLATES, "harness-README.md")), { project: cfg.project, version: VERSION }, {}), { policy: "managed" });

  const state = readJson(path.join(root, "harness/.packs.json"), { rules: {}, skills: {} });
  const facts = factsFromConfig(cfg);
  const sel = selectRules(facts, cfg.project?.tier || "commercial");
  const report = { updated: [], kept: [], added: [], available: [] };
  for (const p of sel) {
    const rel = `harness/rules/${p.pack}.md`;
    const abs = path.join(root, rel);
    let text = readText(abs);
    const installed = new Map(text ? parseRules(text, rel).rules.map((r) => [r.id, r]) : []);
    const missing = [];
    for (const r of p.rules) {
      const prev = state.rules[r.id];
      if (!installed.has(r.id)) {
        if (prev) continue; // removed by the project on purpose
        missing.push(r);
        continue;
      }
      const curBlock = extractBlock(text, r.id);
      const curSha = sha256(curBlock).slice(0, 16);
      const newSha = sha256(r.block).slice(0, 16);
      if (curSha === newSha) continue;
      if (prev && prev.sha === curSha) {
        text = text.replace(curBlock, r.block);
        report.updated.push(r.id);
        state.rules[r.id] = { pack: p.pack, sha: newSha };
      } else report.kept.push(r.id);
    }
    if (missing.length && opts.addNewRules) {
      text = (text ? text.trimEnd() + "\n\n" : `${p.preamble}\n\n`) + missing.map((r) => r.block).join("\n\n") + "\n";
      for (const r of missing) state.rules[r.id] = { pack: p.pack, sha: sha256(r.block).slice(0, 16) };
      report.added.push(...missing.map((r) => r.id));
    } else report.available.push(...missing.map((r) => r.id));
    if (text != null && text !== readText(abs)) w.file(rel, text, { policy: "managed" });
  }
  state.version = VERSION;
  w.file("harness/.packs.json", JSON.stringify(state, null, 2) + "\n", { policy: "managed" });
  // default command rules: replace the ones the project never edited, add new ones
  const cmdRel = cfg.policy?.commands || "harness/policy/commands.json";
  const installedCmds = readJson(path.join(root, cmdRel), null);
  let commands = null;
  if (installedCmds) {
    commands = upgradeCommandPolicy(installedCmds, cfg.project?.tier || "commercial");
    if (commands.updated.length || commands.added.length) w.file(cmdRel, JSON.stringify(commands.policy, null, 2) + "\n", { policy: "force" });
  }
  const hints = [];
  const hasUi = (cfg.components || []).some((c) => ARCHETYPE_GROUPS.ui.includes(c.archetype));
  if (hasUi && !(cfg.verify?.steps || []).includes("look")) hints.push('this project has a UI and `verify` does not wait for its screens to be seen: add "look" to verify.steps in harness/config.json to turn it on');
  const result = { ok: true, dryRun: w.dry, root, from, to: VERSION, rules: report, commands, hints, ops: w.ops, post: {} };
  if (w.dry) return result;
  result.post.sync = cli(root, ["sync"]);
  result.post.check = cli(root, ["check"]);
  result.ok = result.post.sync.code === 0 && result.post.check.code === 0;
  return result;
}

function extractBlock(text, id) {
  const start = text.indexOf(`### ${id} ·`);
  if (start === -1) return "";
  const rest = text.slice(start + 4);
  const m = /\n(?=##+ )/.exec(rest);
  return text.slice(start, m ? start + 4 + m.index : text.length).replace(/\s+$/, "");
}

// ── report ─────────────────────────────────────────────────────────────────────────────────────
function printResult(res) {
  if (!res.ok && res.errors) {
    for (const e of res.errors) console.error(`✖ ${e}`);
    return;
  }
  const count = (op) => res.ops.filter((o) => o.op === op).length;
  const head = res.to ? `upgrade ${res.from} → ${res.to}` : `install harness ${res.version} · tier ${res.tier} · ${res.mode}`;
  console.log(`${res.dryRun ? "[dry-run] " : ""}${head}`);
  console.log(`files: ${count("create")} created · ${count("update")} updated · ${count("kept")} kept · ${count("unchanged")} unchanged${count("remove") ? ` · ${count("remove")} removed` : ""}${count("move") ? ` · ${count("move")} moved` : ""}`);
  if (res.rules?.total != null) {
    console.log(`rules: ${res.rules.total} (${Object.entries(res.rules.byLevel).map(([k, v]) => `${v} ${k}`).join(", ")}${res.rules.custom ? `, ${res.rules.custom} project` : ""}) · packs: ${Object.entries(res.rules.byPack).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    console.log(`skills: ${res.skills.join(", ")}`);
    if (res.adopted.length) console.log(`third-party skills: ${res.adopted.map((s) => `${s.name} (${s.role}, ${s.source}@${s.commit.slice(0, 12)})`).join(", ")}`);
    console.log(`guards: ${res.guards.length} enabled (${res.guards.join(", ")})`);
    console.log(`agents: ${res.agents.join(", ")}`);
  } else if (res.rules) {
    const r = res.rules;
    console.log(`pack rules: ${r.updated.length} updated · ${r.kept.length} kept (edited by project) · ${r.added.length} added · ${r.available.length} new available${r.available.length ? ` (${r.available.slice(0, 12).join(", ")}${r.available.length > 12 ? "…" : ""} — re-run with --add-new-rules)` : ""}`);
    if (res.hints.length) console.log(res.hints.map((h) => `new: ${h}`).join("\n"));
    const c = res.commands;
    if (c) console.log(`command rules: ${c.updated.length} updated${c.updated.length ? ` (${c.updated.join(", ")})` : ""} · ${c.added.length} added${c.added.length ? ` (${c.added.join(", ")})` : ""} · ${c.kept.length} kept (edited by project)${c.kept.length ? ` (${c.kept.join(", ")})` : ""}`);
  }
  for (const o of res.ops.filter((x) => ["kept", "remove", "move", "config"].includes(x.op))) console.log(`  ${o.op.padEnd(7)} ${o.path} ${o.note ? `— ${o.note}` : ""}`);
  for (const o of res.ops.filter((x) => x.op === "note")) console.log(`  note    ${o.note}`);
  for (const n of res.notes || []) console.log(`  note    ${n}`);
  if (res.dryRun) {
    for (const o of res.ops.filter((x) => ["create", "update"].includes(x.op))) console.log(`  ${o.op.padEnd(7)} ${o.path}`);
    return;
  }
  for (const [step, r] of Object.entries(res.post || {})) {
    const last = r.out.split("\n").filter(Boolean).slice(-6).join("\n    ");
    console.log(`${r.code === 0 ? "✔" : "✖"} ${step} (exit ${r.code})${last ? `\n    ${last}` : ""}`);
  }
  if (res.baseline != null) console.log(`baseline: ${res.baseline} pre-existing finding(s) accepted — only new findings fail; the baseline may only shrink.`);
  console.log(res.ok ? "PASS scaffold" : "FAIL scaffold — see the steps above");
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
if (isMainModule(import.meta.url)) {
  const a = args(process.argv.slice(2));
  const root = path.resolve(a.root || process.cwd());
  let res;
  if (a.help || (!a.plan && !a.upgrade)) {
    console.log("usage: node scripts/scaffold.mjs --plan <plan.json> [--root <dir>] [--dry-run] [--json] [--no-baseline] [--no-git-hooks] [--migrate-legacy]\n       node scripts/scaffold.mjs --upgrade [--root <dir>] [--add-new-rules] [--dry-run] [--json]");
    process.exitCode = a.help ? 0 : 2;
  } else {
    if (!isDir(root)) {
      console.error(`✖ ${root} is not a directory`);
      process.exitCode = 2;
    } else if (a.upgrade) res = upgrade(root, { dryRun: Boolean(a["dry-run"]), addNewRules: Boolean(a["add-new-rules"]) });
    else {
      let plan;
      try {
        plan = JSON.parse(fs.readFileSync(path.resolve(a.plan), "utf8"));
      } catch (err) {
        console.error(`✖ cannot read plan ${a.plan}: ${err.message}`);
        process.exitCode = 2;
      }
      if (plan) {
        if (a["no-baseline"]) plan.baseline = false;
        if (a["no-git-hooks"]) plan.gitHooks = false;
        res = install(root, plan, { dryRun: Boolean(a["dry-run"]), migrateLegacy: Boolean(a["migrate-legacy"]) });
      }
    }
    if (res) {
      if (a.json) console.log(JSON.stringify(res, null, 2));
      else printResult(res);
      process.exitCode = res.ok ? 0 : 1;
    }
  }
}
