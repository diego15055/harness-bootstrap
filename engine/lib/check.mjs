import fs from "node:fs";
import path from "node:path";
import { readText, readJson, isDir, exists, estimateTokens } from "./util.mjs";
import { normalizePath } from "./glob.mjs";
import { loadRules, validateRules } from "./rules.mjs";
import { loadGuards, enabledGuards } from "./guards.mjs";
import { loadSkills } from "./skills.mjs";
import { loadPolicy } from "./policy.mjs";
import { runSync } from "./sync.mjs";
import { langOf } from "./scan.mjs";
import { checkSkillset } from "./skillset.mjs";

export function fixtureDir(ctx, guard) {
  return path.join(ctx.harnessDir, "evals", guard.core ? "core" : "", guard.id);
}

/** Load eval cases for a guard: cases.json if present, else bad.* / good.* files. */
export function fixtureCases(ctx, guard) {
  const dir = fixtureDir(ctx, guard);
  if (!isDir(dir)) return [];
  const casesFile = path.join(dir, "cases.json");
  if (exists(casesFile)) {
    // `parts` lets fixtures hold secret-shaped strings without a literal token in the repo
    // (keeps third-party secret scanners and push protection quiet).
    return (readJson(casesFile, []) || []).map((c) => ({
      ...c,
      content: c.file ? readText(path.join(dir, c.file)) : Array.isArray(c.parts) ? c.parts.join("") : c.content,
      as: c.as || `app/${c.file || "case.txt"}`,
    }));
  }
  return fs
    .readdirSync(dir)
    .filter((f) => /^(bad|good)([._-]|$)/.test(f))
    .sort()
    .map((f) => ({ file: f, as: `app/${f}`, content: readText(path.join(dir, f)), expect: f.startsWith("bad") ? "findings" : 0 }));
}

/** Run guard fixtures. Bad must produce ≥1 finding (or `expect` exactly), good must produce 0. */
export function runEvals(ctx, guards) {
  const results = [];
  for (const g of guards) {
    const cases = fixtureCases(ctx, g);
    if (!cases.length) {
      results.push({ guard: g.id, ok: false, message: "no fixtures (add bad.* and good.* under harness/evals/)" });
      continue;
    }
    for (const c of cases) {
      let count = 0;
      let error = null;
      const options = { ...(g.options || {}), ...(c.options || {}) };
      try {
        if (c.project) {
          const files = c.project.files || [];
          const contents = c.project.contents || {};
          const res = g.scanProject({
            files,
            root: ctx.root,
            config: ctx.config,
            options,
            ctx,
            base: c.project.base || (c.project.diff ? "BASE" : undefined),
            git: () => null,
            diffNameStatus: () => c.project.diff || [],
            read: (f) => contents[f] ?? null,
          });
          count = (res || []).length;
        } else {
          const content = c.content ?? "";
          const config = c.config ? { ...ctx.config, ...c.config } : ctx.config;
          const component = (config.components || []).find((x) => c.as.startsWith(x.path + "/")) || null;
          const res = g.scan({ file: c.as, content, lines: content.split(/\r?\n/), lang: langOf(c.as), options, config, component, ctx: { ...ctx, config } });
          count = (res || []).length;
        }
      } catch (err) {
        error = err.message;
      }
      const want = c.expect;
      const ok = !error && (want === "findings" ? count > 0 : count === want);
      results.push({ guard: g.id, case: c.file || c.as, ok, count, want, message: error || (ok ? "" : `expected ${want === "findings" ? "≥1" : want} finding(s), got ${count}`) });
    }
  }
  return results;
}

export async function runCheck(ctx, { skipSync = false } = {}) {
  const errors = [];
  const warnings = [];
  const push = (list, file, message) => list.push({ file, message });

  for (const e of ctx.configErrors) push(errors, "harness/config.json", e);

  const { guards, errors: gErr } = await loadGuards(ctx);
  for (const e of gErr) push(errors, e.file, e.message);
  for (const id of ctx.config.guards?.enabled || []) if (!guards.has(id)) push(errors, "harness/config.json", `guards.enabled references unknown guard "${id}"`);

  const { skills, errors: sErr } = loadSkills(ctx);
  for (const e of sErr) push(errors, e.file, e.message);

  const { rules, errors: rErr } = loadRules(ctx);
  for (const e of rErr) push(errors, `${e.file}:${e.line}`, e.message);
  const v = validateRules(rules, ctx, { guards: new Set(guards.keys()), skills: new Set(skills.map((s) => s.name)) });
  for (const e of v.errors) push(errors, `${e.file}:${e.line}`, e.message);
  for (const w of v.warnings) push(warnings, `${w.file}:${w.line}`, w.message);
  const adopted = checkSkillset(ctx, rules, skills.map((s) => s.name));
  for (const e of adopted.errors) push(errors, e.file, e.message);
  for (const w of adopted.warnings) push(warnings, w.file, w.message);
  const disabledRefs = new Set();
  const active = new Set(enabledGuards(guards, ctx.config).map((g) => g.id));
  for (const r of rules) for (const vv of r.verify) if (vv.startsWith("guard:") && !active.has(vv.slice(6))) disabledRefs.add(`${r.id}→${vv.slice(6)}`);
  if (disabledRefs.size) push(warnings, "harness/rules", `rules verified by disabled guards: ${[...disabledRefs].slice(0, 8).join(", ")}${disabledRefs.size > 8 ? " …" : ""}`);

  for (const g of enabledGuards(guards, ctx.config)) {
    const dir = path.join(ctx.harnessDir, "evals", g.core ? "core" : "", g.id);
    if (!isDir(dir)) push(errors, normalizePath(path.relative(ctx.root, dir)), `guard "${g.id}" has no eval fixtures`);
  }

  try {
    loadPolicy(ctx);
  } catch (err) {
    push(errors, "harness/policy", err.message);
  }

  const entry = ctx.config.agents?.entry || "AGENTS.md";
  const entryText = readText(path.join(ctx.root, entry));
  if (entryText == null) push(errors, entry, "missing entry file (run `harness sync`)");
  else {
    const tokens = estimateTokens(entryText);
    const budget = ctx.config.agents?.entryBudgetTokens || 1200;
    if (tokens > budget) push(errors, entry, `~${tokens} tokens exceeds entryBudgetTokens ${budget}: move detail into rules, skills or docs`);
  }

  if (!skipSync) {
    const drift = runSync(ctx, rules, { check: true });
    for (const e of drift.errors) push(errors, "sync", e);
    if (drift.changed.length || drift.removed.length) {
      push(errors, "sync", `agent adapters out of date (${[...drift.changed, ...drift.removed].slice(0, 6).join(", ")}${drift.changed.length + drift.removed.length > 6 ? " …" : ""}) — run \`harness sync\``);
    }
  }
  return { ok: errors.length === 0, errors, warnings, counts: { rules: rules.length, guards: guards.size, skills: skills.length, adopted: adopted.count } };
}
