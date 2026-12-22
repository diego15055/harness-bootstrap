#!/usr/bin/env node
// harness-bootstrap · skillset — which third-party skills and UI kits fit a plan.
//
//   node scripts/skillset.mjs --plan <plan.json> [--format text|json]
//
// Read-only and offline: it proposes from packs/skillset.json (skills read at a pinned commit) and
// prints the commands. The agent runs them only after the user approved them at gate G1.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, isMainModule } from "../engine/lib/util.mjs";
import { ARCHETYPE_GROUPS, evalWhen, factsFromConfig } from "../engine/lib/config.mjs";

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const loadCatalog = () => readJson(path.join(SKILL_ROOT, "packs/skillset.json"));

/** Exact commit, one copy in `.agents/skills`, no `--yes`: that flag also skips the audit block. */
export function installCommand(entry, catalog = loadCatalog()) {
  const { cli } = catalog;
  return `npx --yes ${cli.package}@${cli.version} add ${entry.source}${entry.commit ? `@${entry.commit}` : ""} --skill ${entry.name} -a ${cli.agent} --copy`;
}

const FRAMEWORKS = ["next", "nuxt", "remix", "astro", "angular", "react", "vue", "svelte", "solid", "nestjs", "fastify", "express", "hono", "koa", "spring-boot", "spring", "quarkus", "micronaut", "ktor", "aspnet", "dotnet", "gin", "echo", "chi", "fiber", "actix", "axum", "rocket", "laravel", "symfony", "django", "fastapi", "flask", "rails", "flutter", "react-native", "expo"];
const RUNS_CODE = (c) => !["library", "infra", "docs"].includes(c.archetype) && c.stack.length > 0;

const factsOf = (component, plan) => factsFromConfig({ components: [component], flags: plan.flags || {}, project: plan.project || {} });

/** Catalog entries that fit, merged per skill with the components they apply to. */
export function recommend(plan, catalog = loadCatalog()) {
  const components = (plan.components || []).map((c) => ({ ...c, stack: (c.stack || []).map((s) => String(s).toLowerCase()) }));
  const declined = plan.skillset?.declined || {};
  const skills = [];
  for (const s of catalog.skills) {
    if (declined[s.name] || (s.unless === "design-system" && plan.ux?.system)) continue;
    const fits = components.filter((c) => evalWhen(s.when, factsOf(c, plan)));
    if (fits.length) skills.push({ ...s, appliesTo: fits.map((c) => `@component:${c.name}`), install: installCommand(s, catalog) });
  }
  const ui = components.filter((c) => ARCHETYPE_GROUPS.ui.includes(c.archetype));
  const kits = ui.map((c) => ({ component: c.name, options: plan.ux?.system ? [] : catalog.kits.filter((k) => evalWhen(k.when, factsOf(c, plan))) }));
  const covered = new Set(skills.flatMap((s) => s.appliesTo.map((a) => `${a.slice(11)}|${s.role}`)));
  const open = components.filter((c) => RUNS_CODE(c) && !covered.has(`${c.name}|framework`)).map((c) => ({ component: c.name, role: "framework", search: FRAMEWORKS.find((f) => c.stack.includes(f)) || c.stack[0] }));
  return { skills, kits, open, notProposed: catalog.notProposed };
}

/** Fill a plan's skillset entries from the catalog; what the plan says wins. */
export function resolveSkillset(plan, catalog = loadCatalog()) {
  const suggested = new Map(recommend({ ...plan, skillset: { ...plan.skillset, declined: {} }, ux: { ...plan.ux, system: undefined } }, catalog).skills.map((s) => [s.name, s]));
  return Object.entries(plan.skillset?.skills || {}).map(([name, e]) => {
    const known = catalog.skills.find((s) => s.name === name);
    const base = suggested.get(name) || known || {};
    const entry = { ...base, ...(e || {}), name };
    // the catalog read one commit: at another one, its hash and its audit say nothing
    const same = known && entry.source === known.source && entry.commit === known.commit;
    if (!same) for (const k of ["hash", "audit", "read"]) if (!(e || {})[k]) delete entry[k];
    return entry;
  });
}

function text(r) {
  const L = [];
  L.push("Skills to propose (ask before installing any of them):");
  if (!r.skills.length) L.push("  none in the catalog for this stack");
  for (const s of r.skills) {
    L.push(`  ${s.name} — ${s.role} · ${s.appliesTo.join(", ")}`, `    from    ${s.source}@${s.commit.slice(0, 12)} · ${s.license} · ${s.audit}`, `    why     ${s.why}`, `    read    ${s.read}`, `    install ${s.install}`);
  }
  for (const k of r.kits) {
    if (!k.options.length) continue;
    L.push("", `UI kit for ${k.component} (choose one and record it in ux.kit):`);
    for (const o of k.options) L.push(`  ${o.id} — ${o.chooseWhen}`, `    gives ${o.gives}`, `    costs ${o.costs}`);
  }
  if (r.open.length) {
    L.push("", "No reviewed skill for:");
    for (const o of r.open) L.push(`  ${o.component} · ${o.role} — optional: \`npx skills find ${o.search}\`, then judge it (references/skillset.md)`);
  }
  return L.join("\n");
}

if (isMainModule(import.meta.url)) {
  const argv = process.argv.slice(2);
  const value = (k) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const file = value("plan");
  if (!file) {
    console.error("usage: node scripts/skillset.mjs --plan <plan.json> [--format text|json]");
    process.exit(1);
  }
  const plan = readJson(path.resolve(file), null);
  if (!plan) {
    console.error(`✖ cannot read ${file}`);
    process.exit(1);
  }
  const r = recommend(plan);
  console.log(value("format") === "json" ? JSON.stringify(r, null, 2) : text(r));
}
