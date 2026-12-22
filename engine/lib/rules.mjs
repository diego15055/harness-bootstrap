import fs from "node:fs";
import path from "node:path";
import { normalizePath, matchAny } from "./glob.mjs";
import { estimateTokens, readText, isDir } from "./util.mjs";
import { resolveScope, componentFor, TIERS, ARCHETYPES, ARCHETYPE_GROUPS } from "./config.mjs";

export const LEVELS = ["MUST", "SHOULD", "MAY"];
export const ID_RE = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-[0-9]{2,3}$/;
const HEADING_RE = /^###\s+(.+?)\s*$/;
const RULE_HEADING_RE = /^(\S+)\s+·\s+(MUST|SHOULD|MAY)\s+·\s+(.+)$/;
const META_RE = /^-\s+([a-z_]+):\s*(.*)$/;
const VERIFY_KINDS = ["guard", "test", "lint", "ci", "hook", "skill", "review"];
const HOOK_EVENTS = ["pre-tool", "post-tool", "session-start", "stop"];
export const MAX_BODY_WORDS = 120;

/** Split on `sep` outside of {braces} and [brackets]; strip backticks and whitespace. */
export function splitList(value, sep = ",") {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of String(value || "")) {
    if (ch === "{" || ch === "[") depth++;
    if (ch === "}" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim().replace(/^`|`$/g, "").trim()).filter(Boolean);
}

export function parseRules(text, file = "<memory>") {
  const rules = [];
  const errors = [];
  const lines = String(text).split(/\r?\n/);
  let cur = null;
  let phase = "none";
  const finish = () => {
    if (!cur) return;
    cur.body = cur.bodyLines.join("\n").trim();
    delete cur.bodyLines;
    rules.push(cur);
    cur = null;
  };
  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const h = HEADING_RE.exec(line);
    if (h && !line.startsWith("####")) {
      finish();
      const m = RULE_HEADING_RE.exec(h[1]);
      if (!m) {
        errors.push({ file, line: lineNo, message: `Malformed rule heading "${h[1]}" (expected "### ID · MUST|SHOULD|MAY · Title")` });
        phase = "none";
        return;
      }
      cur = {
        id: m[1], level: m[2], title: m[3].trim(), scope: [], verify: [], refs: "", tier: "", when: "",
        origin: "", tags: [], file, line: lineNo, bodyLines: [], meta: {},
      };
      phase = "meta";
      return;
    }
    if (/^#{1,2}\s/.test(line)) {
      finish();
      phase = "none";
      return;
    }
    if (!cur) return;
    if (phase === "meta") {
      const mm = META_RE.exec(line.trim());
      if (mm) {
        const [, key, value] = mm;
        cur.meta[key] = value;
        if (key === "scope") cur.scope = splitList(value);
        else if (key === "verify") cur.verify = splitList(value);
        else if (key === "tags") cur.tags = splitList(value);
        else if (key in cur && typeof cur[key] === "string") cur[key] = value.trim();
        else errors.push({ file, line: lineNo, message: `${cur.id}: unknown metadata key "${key}"` });
        return;
      }
      if (line.trim() === "") {
        phase = "body";
        return;
      }
      phase = "body";
    }
    if (phase === "body") cur.bodyLines.push(line);
  });
  finish();
  return { rules, errors };
}

export function ruleFiles(ctx) {
  const files = [];
  for (const dir of ctx.config.rules?.dirs || []) {
    const abs = path.resolve(ctx.root, dir);
    if (!isDir(abs)) continue;
    const stack = [abs];
    while (stack.length) {
      const d = stack.pop();
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.name.endsWith(".md") && e.name.toLowerCase() !== "readme.md") files.push(p);
      }
    }
  }
  return files.sort();
}

export function loadRules(ctx) {
  const all = [];
  const errors = [];
  for (const file of ruleFiles(ctx)) {
    const relFile = normalizePath(path.relative(ctx.root, file));
    const res = parseRules(readText(file) || "", relFile);
    all.push(...res.rules);
    errors.push(...res.errors);
  }
  return { rules: all, errors };
}

/**
 * Validate rules. Returns { errors, warnings } as arrays of {file, line, message}.
 * `known` = { guards: Set, skills: Set } for reference checks (optional).
 */
export function validateRules(rules, ctx, known = {}, { pack = false } = {}) {
  const errors = [];
  const warnings = [];
  const seen = new Map();
  for (const r of rules) {
    const at = { file: r.file, line: r.line };
    if (!ID_RE.test(r.id)) errors.push({ ...at, message: `${r.id}: invalid id (expected e.g. SEC-AUTHZ-01)` });
    if (seen.has(r.id)) errors.push({ ...at, message: `${r.id}: duplicate id (also at ${seen.get(r.id)})` });
    seen.set(r.id, `${r.file}:${r.line}`);
    if (!r.scope.length) errors.push({ ...at, message: `${r.id}: missing scope` });
    if (!r.verify.length) errors.push({ ...at, message: `${r.id}: missing verify` });
    if (pack && !r.tier) errors.push({ ...at, message: `${r.id}: pack rules require tier` });
    if (r.tier && !TIERS.includes(r.tier)) errors.push({ ...at, message: `${r.id}: tier must be one of ${TIERS.join(", ")}` });
    if (!r.body) errors.push({ ...at, message: `${r.id}: empty body` });
    const words = r.body ? r.body.split(/\s+/).filter(Boolean).length : 0;
    if (words > MAX_BODY_WORDS) warnings.push({ ...at, message: `${r.id}: body has ${words} words (max ${MAX_BODY_WORDS}); move rationale to an ADR` });
    for (const v of r.verify) {
      const [kind, ...restParts] = v.split(":");
      const rest = restParts.join(":").trim();
      if (!VERIFY_KINDS.includes(kind)) {
        errors.push({ ...at, message: `${r.id}: unknown verify kind "${v}" (use ${VERIFY_KINDS.join(", ")})` });
        continue;
      }
      if (kind !== "review" && !rest) errors.push({ ...at, message: `${r.id}: verify "${kind}" needs a target (${kind}:<value>)` });
      if (kind === "guard" && known.guards && !known.guards.has(rest)) errors.push({ ...at, message: `${r.id}: verify references unknown guard "${rest}"` });
      if (kind === "skill" && known.skills && !known.skills.has(rest)) warnings.push({ ...at, message: `${r.id}: verify references skill "${rest}" which is not installed` });
      if (kind === "hook" && !HOOK_EVENTS.includes(rest)) errors.push({ ...at, message: `${r.id}: unknown hook event "${rest}"` });
    }
    if (!pack) {
      const { unknown } = resolveScope(r.scope, ctx.config);
      for (const u of unknown) errors.push({ ...at, message: `${r.id}: unknown scope alias "${u}"` });
    }
  }
  return { errors, warnings };
}

/** Rules whose resolved scope matches any of the given repo-relative paths, most relevant first. */
export function rulesFor(paths, rules, config) {
  const rels = paths.map(normalizePath);
  const comps = rels.map((p) => componentFor(p, config)).filter(Boolean);
  const priority = packPriority(comps.map((c) => c.archetype));
  const out = [];
  for (const r of rules) {
    const m = matchKind(r, rels, config);
    if (m) out.push(Object.assign(r, { _targeted: m === "targeted", _rank: priority(r.file) }));
  }
  const level = (r) => LEVELS.indexOf(r.level);
  // targeted MUST · targeted SHOULD · broad MUST · broad SHOULD · MAY; then native pack first
  const band = (r) => (r.level === "MAY" ? 4 : (r._targeted ? 0 : 2) + (r.level === "SHOULD" ? 1 : 0));
  return out.sort((a, b) => band(a) - band(b) || a._rank - b._rank || level(a) - level(b) || a.id.localeCompare(b.id));
}

const BROAD = (item) => item === "@all" || item.startsWith("@component:") || ARCHETYPES.includes(item.slice(1)) || Boolean(ARCHETYPE_GROUPS[item.slice(1)]);

/** "targeted" when a specific pattern (alias like @migrations, or a glob) matches; "broad" when only component/archetype scope does. */
function matchKind(r, rels, config) {
  let kind = null;
  for (const item of r.scope) {
    const { globs } = resolveScope([item], config);
    if (!globs.length || !rels.some((p) => matchAny(p, globs))) continue;
    if (!BROAD(item.trim())) return "targeted";
    kind = "broad";
  }
  return kind;
}

const NATIVE_PACK = {
  "backend-service": "backend", worker: "backend", "web-frontend": "frontend", "desktop-app": "frontend",
  "mobile-app": "mobile", infra: "infra", "data-pipeline": "data-ml", "ml-model": "data-ml",
  library: "library-cli", cli: "library-cli", embedded: "embedded", game: "frontend",
};
const PACKS = ["core", "security", "backend", "domain-invariants", "frontend", "mobile", "infra", "data-ml", "ai-llm", "library-cli", "embedded", "compliance"];
const LATE = ["compliance", "ai-llm", "core"];

function packPriority(archetypes) {
  const native = new Set(archetypes.map((a) => NATIVE_PACK[a]).filter(Boolean));
  return (file) => {
    const base = String(file || "").split("/").pop().replace(/\.md$/, "");
    if (!PACKS.includes(base)) return 0; // project-owned rules first
    if (native.has(base)) return 1;
    if (base === "domain-invariants") return 2;
    if (base === "security") return 3;
    if (LATE.includes(base)) return 6 + LATE.indexOf(base);
    return 5;
  };
}

export function renderRule(r) {
  const verify = r.verify.join(" · ");
  const yields = r.yieldsTo?.length ? `\nyields to: skill ${r.yieldsTo.join(", ")} — follow the skill where they disagree` : "";
  return `### ${r.id} · ${r.level} · ${r.title}\nverify: ${verify}${yields}\n${r.body}\n`;
}

/**
 * Render rules within a token budget: bodies for the most relevant rules (see rulesFor), then
 * titles, then bare IDs grouped by file — nothing is silently dropped and output stays bounded.
 * Project-wide (@all) rules are listed in the entry file, so they appear here by ID only unless --full.
 */
export function renderRulesFor(paths, matched, config, { budget, full = false, header = true, skills = [] } = {}) {
  const limit = full ? Infinity : budget ?? config.rules?.budgetTokens ?? 1500;
  const comps = [...new Set(paths.map((p) => componentFor(p, config)).filter(Boolean).map((c) => `${c.name} (${c.archetype})`))];
  const isGlobal = (r) => resolveScope(r.scope, config).globs.includes("**");
  const global = full ? [] : matched.filter(isGlobal);
  const candidates = full ? matched : matched.filter((r) => !isGlobal(r));
  let text = "";
  if (header) {
    const where = paths.length === 1 ? paths[0] : `${paths.length} paths`;
    text += `# Rules for ${where}${comps.length ? ` — component: ${comps.join(", ")}` : ""}\n`;
    text += `${matched.length} rules (${LEVELS.map((l) => `${matched.filter((r) => r.level === l).length} ${l}`).join(", ")}), most relevant first. MUST = blocking; SHOULD = deviation needs a stated reason.\n\n`;
  }
  const load = skills.filter((s) => !s.problem);
  if (load.length) text += `## Load these skills first\n${load.map((s) => `- **${s.name}** (${s.role}) — ${s.loadWhen}`).join("\n")}\n\n`;
  for (const s of skills) if (s.problem) text += `**Do not load the skill ${s.name}:** ${s.problem}\n\n`;
  let used = estimateTokens(text);
  const bodies = [];
  const rest = [];
  for (const r of candidates) {
    const block = renderRule(r);
    const cost = estimateTokens(block);
    if (!rest.length && used + cost <= limit) {
      bodies.push(block);
      used += cost;
    } else rest.push(r);
  }
  text += bodies.join("\n");
  if (rest.length) {
    const titleBudget = Math.max(200, Math.round(limit * 0.25));
    const titled = [];
    let tUsed = 0;
    for (const r of rest) {
      const line = `- ${r.id} · ${r.level} · ${r.title}`;
      const cost = estimateTokens(line);
      if (tUsed + cost > titleBudget) break;
      titled.push(line);
      tUsed += cost;
    }
    text += `\n## Also applies (\`rules-for --full\` or \`rules-for --id <ID>\` for bodies)\n${titled.join("\n")}\n`;
    const ids = rest.slice(titled.length);
    if (ids.length) text += groupIds(ids, "More") + "\n";
  }
  if (global.length) text += `\n${groupIds(global, "Always-on (project-wide, listed in AGENTS.md)")}\n`;
  if (!matched.length) text += "No harness rules match these paths.\n";
  return { text, tokens: estimateTokens(text), shown: bodies.length, summarized: matched.length - bodies.length };
}

function groupIds(rules, label) {
  const by = new Map();
  for (const r of rules) {
    const k = String(r.file || "rules").split("/").pop().replace(/\.md$/, "");
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r.id);
  }
  return `${label}: ` + [...by].map(([k, ids]) => `${k} ${ids.join(" ")}`).join(" · ");
}
