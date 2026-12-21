// Health report + maturity score for an installed harness.
import path from "node:path";
import fs from "node:fs";
import { readText, exists, isDir, git, isGitRepo, listFiles, estimateTokens } from "./util.mjs";
import { matchAny } from "./glob.mjs";
import { resolveScope } from "./config.mjs";
import { loadRules } from "./rules.mjs";
import { loadGuards, enabledGuards, loadBaseline, baselineTotal } from "./guards.mjs";
import { loadSkills } from "./skills.mjs";
import { readLastVerify, activePlans } from "./state.mjs";
import { AGENTS, hookConfig } from "./agents.mjs";
import { runCheck } from "./check.mjs";

export const DIMENSIONS = {
  context: "Context — the agent finds what it needs without reading everything",
  constraints: "Constraints — architecture and rules are explicit and machine-checkable",
  feedback: "Feedback — fast, trustworthy signals tell the agent when it is wrong",
  enforcement: "Enforcement — the same gates run in the agent, in git and in CI",
  memory: "Memory — decisions, plans and progress survive between sessions",
  security: "Security — secrets, supply chain and destructive actions are contained",
};

export async function runDoctor(ctx) {
  const items = [];
  const add = (dimension, ok, label, fix = "", severity = "warning") => items.push({ dimension, ok: Boolean(ok), label, fix, severity: ok ? "ok" : severity });
  const { config, root } = ctx;
  const files = listFiles(root);
  const major = Number(process.versions.node.split(".")[0]);
  add("feedback", major >= 18, `Node.js ${process.versions.node} (≥ 18 required)`, "Install Node.js 18 or newer.", "error");

  const check = await runCheck(ctx);
  add("constraints", check.ok, `harness check: ${check.errors.length} error(s), ${check.warnings.length} warning(s)`, "Run `harness check` and fix the listed errors.", "error");

  // context
  const entry = config.agents?.entry || "AGENTS.md";
  const entryText = readText(path.join(root, entry)) || "";
  const tokens = estimateTokens(entryText);
  add("context", entryText && tokens <= (config.agents?.entryBudgetTokens || 1200), `${entry} ~${tokens} tokens (budget ${config.agents?.entryBudgetTokens || 1200})`, "Trim the entry file; it is a map, not a manual.");
  add("context", exists(path.join(root, "docs/ARCHITECTURE.md")), "docs/ARCHITECTURE.md present", "Create it: components, trust boundaries, data ownership.");
  const todo = files.filter((f) => /^(docs\/|harness\/skills\/|AGENTS\.md$)/.test(f) && /\.md$/.test(f)).flatMap((f) => {
    const n = (readText(path.join(root, f)) || "").split("TODO(harness)").length - 1;
    return n ? [`${f} (${n})`] : [];
  });
  add("context", todo.length === 0, `${todo.length} file(s) with TODO(harness) placeholders`, `Fill them with project facts (or delete the section with a reason): ${todo.slice(0, 4).join(", ")}${todo.length > 4 ? ", …" : ""}`);
  const { skills } = loadSkills(ctx);
  add("context", skills.length >= 2, `${skills.length} project skill(s)`, "Add task skills (feature-workflow, backend-craft, …).");
  for (const comp of config.components || []) {
    const p = comp.path === "." ? "" : comp.path;
    // greenfield: planned components do not exist until their first plan step creates them
    const planned = !files.some((f) => !/^(harness|docs|\.[^/]+)\//.test(f) && !/^(\.[^/]+|[^/]+\.md)$/.test(f));
    if (p && !isDir(path.join(root, p))) add("context", false, `component ${comp.name}: path ${comp.path} does not exist${planned ? " yet (planned)" : ""}`, planned ? "Create it in the plan step that introduces it." : "Fix components[].path in harness/config.json.", planned ? "info" : "error");
  }

  // constraints
  const { rules } = loadRules(ctx);
  const reviewOnly = rules.filter((r) => r.verify.every((v) => v === "review"));
  const ratio = rules.length ? reviewOnly.length / rules.length : 0;
  add("constraints", rules.length > 0, `${rules.length} rules (${rules.filter((r) => r.level === "MUST").length} MUST)`, "Scaffold rules from packs or write project rules.", "error");
  add("constraints", ratio <= 0.35, `${Math.round(ratio * 100)}% of rules are verified by review only`, "Turn recurring review findings into guards or tests (skill: harness-evolve).");
  const stale = rules.filter((r) => {
    const { globs } = resolveScope(r.scope, config);
    return globs.length > 0 && !globs.includes("**") && !files.some((f) => matchAny(f, globs));
  });
  add("constraints", stale.length === 0, `${stale.length} rule(s) whose scope matches no file`, `Review scopes: ${stale.slice(0, 5).map((r) => r.id).join(", ")}`, "info");
  const multi = (config.components || []).length > 1;
  add("constraints", !multi || (config.components || []).every((c) => Array.isArray(c.dependsOn)), "component dependencies declared (dependsOn)", "Declare dependsOn for every component so the boundaries guard can enforce isolation.");

  // feedback
  const { guards } = await loadGuards(ctx);
  const active = enabledGuards(guards, config);
  add("feedback", active.length >= 8, `${active.length} guard(s) enabled`, "Enable the guards relevant to your stack.");
  for (const comp of config.components || []) {
    const has = (k) => Boolean(comp.commands?.[k]);
    add("feedback", has("test"), `component ${comp.name}: test command`, `Set components.${comp.name}.commands.test.`);
    if (!["docs", "infra"].includes(comp.archetype)) add("feedback", has("lint") || has("typecheck"), `component ${comp.name}: lint/typecheck command`, `Set components.${comp.name}.commands.lint or typecheck.`);
  }
  layerChecks(config, new Set(active.map((g) => g.id)), add);
  const lv = readLastVerify(ctx);
  add("feedback", lv?.ok, lv ? `last verify ${lv.ok ? "passed" : "FAILED"} at ${lv.at}` : "verify has never run", "Run `harness verify`.");

  // enforcement
  const enabled = (config.agents?.enabled || []).filter((a) => AGENTS[a]);
  for (const a of enabled) {
    const hc = AGENTS[a].hooks ? hookConfig(a, ctx.harnessRel) : null;
    if (!hc) {
      add("enforcement", true, `${AGENTS[a].name}: no native hook API — covered by git hooks + CI`, "", "info");
      continue;
    }
    const text = readText(path.join(root, hc.file)) || "";
    add("enforcement", text.includes("harness.mjs") && text.includes(" hook "), `${AGENTS[a].name}: hooks in ${hc.file}`, "Run `harness sync`.", "error");
  }
  const hooksPath = isGitRepo(root) ? git(root, ["config", "--get", "core.hooksPath"])?.trim() : null;
  const husky = exists(path.join(root, ".husky")) && (readText(path.join(root, ".husky/pre-commit")) || "").includes("harness");
  const lefthook = ["lefthook.yml", "lefthook.yaml", ".lefthook.yml"].some((f) => (readText(path.join(root, f)) || "").includes("harness"));
  const precommit = (readText(path.join(root, ".pre-commit-config.yaml")) || "").includes("harness");
  add("enforcement", hooksPath === ".githooks" || husky || lefthook || precommit, `git hooks ${hooksPath === ".githooks" ? "installed (.githooks)" : husky ? "via husky" : lefthook ? "via lefthook" : precommit ? "via pre-commit" : "NOT installed"}`, "Run `node harness/bin/harness.mjs install-hooks` (each clone).");
  const ciFiles = files.filter((f) => matchAny(f, [".github/workflows/*.y*ml", ".gitlab-ci.yml", ".gitlab/**/*.y*ml", ".circleci/config.yml", "azure-pipelines.yml", "Jenkinsfile", "bitbucket-pipelines.yml", ".buildkite/**"]));
  const ciRuns = ciFiles.some((f) => /harness\.mjs\s+(verify|guard|check)/.test(readText(path.join(root, f)) || ""));
  add("enforcement", ciRuns, ciRuns ? "CI runs the harness" : "CI does not run the harness", "Add a CI job running `node harness/bin/harness.mjs verify --ci`.", "error");
  const gi = readText(path.join(root, ".gitignore")) || "";
  add("enforcement", gi.includes("state/.cache"), ".gitignore excludes harness/state/.cache", "Add `harness/state/.cache/` to .gitignore.");

  // memory
  const adrDir = path.join(root, "docs/adr");
  const adrs = isDir(adrDir) ? fs.readdirSync(adrDir).filter((f) => /^\d{4}-.*\.md$/.test(f)) : [];
  add("memory", adrs.length >= 1, `${adrs.length} ADR(s)`, "Record high-cost-of-reversal decisions in docs/adr/ (skill: adr-writer).");
  add("memory", exists(path.join(root, config.state?.progress || "docs/PROGRESS.md")), "progress log present", "Create docs/PROGRESS.md (session handoff log).");
  const plans = activePlans(ctx);
  add("memory", plans.length <= 1, `${plans.length} active plan(s)`, "Keep one active plan; move finished ones to docs/plans/completed/.", "info");

  // security
  const sec = ["secrets", "env-files", "deps-pinning", "ci-hardening", "dangerous-code", "shell-safety"];
  const activeIds = new Set(active.map((g) => g.id));
  const missing = sec.filter((g) => guards.has(g) && !activeIds.has(g));
  add("security", missing.length === 0, missing.length ? `security guards disabled: ${missing.join(", ")}` : "core security guards enabled", "Enable them in harness/config.json guards.enabled.");
  const base = loadBaseline(ctx);
  const total = baselineTotal(base);
  const ageDays = base.generatedAt ? Math.round((Date.now() - Date.parse(base.generatedAt)) / 86400000) : 0;
  add("security", total === 0 || ageDays <= 90, `baseline: ${total} accepted finding(s)${base.generatedAt ? `, ${ageDays}d old` : ""}`, "Burn down the baseline: fix findings, then `harness guard --update-baseline`.", total > 0 ? "warning" : "ok");
  const envTracked = files.filter((f) => /(^|\/)\.env(\.[\w-]+)?$/.test(f) && !/\.(example|sample|template|dist)$/.test(f));
  add("security", envTracked.length === 0, envTracked.length ? `secret files present in the repo: ${envTracked.slice(0, 3).join(", ")}` : "no .env files tracked", "Remove from git, rotate the secrets, keep only .env.example.", "error");

  const score = {};
  for (const d of Object.keys(DIMENSIONS)) {
    const list = items.filter((i) => i.dimension === d && i.severity !== "info");
    score[d] = list.length ? Math.round((4 * list.filter((i) => i.ok).length) / list.length) : 4;
  }
  const overall = Math.round((10 * Object.values(score).reduce((s, x) => s + x, 0)) / Object.keys(score).length) / 10;
  const errorsCount = items.filter((i) => !i.ok && i.severity === "error").length;
  return { items, score, overall, ok: errorsCount === 0 };
}

// Archetypes with an internal dependency direction worth enforcing (references: architecture-patterns §3, §8).
const LAYERED = new Set(["backend-service", "worker", "web-frontend", "mobile-app", "desktop-app", "data-pipeline", "ml-model", "cli", "game"]);
// Languages the layers guard parses vs. stacks it cannot (those enforce direction with module or build-target visibility).
const PARSED = /^(?:typescript|javascript|node|deno|bun|python|go|golang|java|kotlin|csharp|c#|dotnet|\.net|rust|php|ruby)$/i;
const UNPARSED = /^(?:swift|swiftui|dart|flutter|c|cpp|c\+\+|objective-c|objc|gdscript|godot|unreal)$/i;

/** ARCH-02: from commercial up, layered components declare `layers`, and declared layers are enforced. */
export function layerChecks(config, activeIds, add) {
  const tier = config.project?.tier || "mvp";
  const comps = config.components || [];
  if (tier !== "mvp") {
    for (const comp of comps) {
      if (!LAYERED.has(comp.archetype)) continue;
      const n = Array.isArray(comp.layers) ? comp.layers.length : 0;
      const stack = comp.stack || [];
      if (!n && stack.some((s) => UNPARSED.test(s)) && !stack.some((s) => PARSED.test(s))) {
        add("constraints", true, `component ${comp.name}: layers are not parsed for ${stack.join("/")}; enforce direction with module or build-target visibility`, "", "info");
        continue;
      }
      add(
        "constraints",
        n >= 2,
        n >= 2 ? `component ${comp.name}: ${n} layers declared` : `component ${comp.name}: ${n ? "a single layer" : "no layers"} declared (${tier} tier, ${comp.archetype})`,
        `Declare at least two layers for ${comp.name} in harness/config.json (components[].layers; format and templates in harness/README.md, "Layers"), record the shape in an ADR (ARCH-05), and the layers guard will enforce the direction (ARCH-02).`,
      );
    }
  }
  if (comps.some((c) => Array.isArray(c.layers) && c.layers.length)) {
    add("constraints", activeIds.has("layers"), "layers guard enabled for the declared layers", "Add `layers` to guards.enabled in harness/config.json; until then the declared layers are documentation only.");
  }
}
