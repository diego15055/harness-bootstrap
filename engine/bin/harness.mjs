#!/usr/bin/env node
// harness — agent-agnostic engineering harness CLI. Zero dependencies, Node.js >= 18.
// Docs: harness/README.md · Spec: https://github.com/ (references/harness-spec.md in harness-bootstrap)
import fs from "node:fs";
import path from "node:path";
import { loadContext } from "../lib/config.mjs";
import { parseArgs, c, readText, listFiles, stagedFiles, changedFiles, stagedContent, isGitRepo, git, estimateTokens, exists, isBootstrapSkill } from "../lib/util.mjs";
import { normalizePath } from "../lib/glob.mjs";
import { loadRules, rulesFor, renderRulesFor, renderRule } from "../lib/rules.mjs";
import { loadGuards, enabledGuards, runGuards, loadBaseline, classify, nextBaseline, saveBaseline, baselineGrowthSince } from "../lib/guards.mjs";
import { guardSummary, renderGuardText, renderSarif } from "../lib/report.mjs";
import { runCheck, runEvals } from "../lib/check.mjs";
import { runVerify } from "../lib/verify.mjs";
import { runSync } from "../lib/sync.mjs";
import { runHook } from "../lib/hooks.mjs";
import { loadPolicy, decidePath, decideCommand, canonical } from "../lib/policy.mjs";
import { renderStatus } from "../lib/state.mjs";
import { runDoctor, DIMENSIONS } from "../lib/doctor.mjs";
import { newArtifact } from "../lib/newcmd.mjs";
import { loadSkills } from "../lib/skills.mjs";
import { SKILL_STORE, loadSkillset, skillsForPaths, annotateYields, integrityProblem, scanSkill, buildEntry, saveSkillset, checkSkillset, componentsOf } from "../lib/skillset.mjs";
import { capture, record, finish, skip, lookStatus, VIEWPORTS, toOpen } from "../lib/look.mjs";

const HELP = `harness — keep AI coding agents on track (rules · guards · hooks · verify)

Usage: node harness/bin/harness.mjs <command> [options]

Session
  status                         Briefing: active plan, last handoff, last verify, git state
  rules-for <path…> [--full] [--json] | rules-for --id <ID[,ID…]>
                                 Rules that apply to these paths (most relevant first, budgeted)
Quality gates
  verify [--fast] [--component <name>] [--changed] [--bail] [--ci]
                                 Definition of Done: check + guard + component lint/typecheck/test/build
  guard [paths…] [--staged | --changed[=<ref>]] [--base <ref>] [--format text|json|sarif]
        [--update-baseline [--allow-growth]] [--all-findings] [--strict] [--out <file>] [--ci]
                                 Deterministic scanners; only NEW findings fail (ratchet baseline)
  check                          Harness integrity (config, rules, guards↔fixtures, skills, budgets, adapter drift)
  eval                           Run guard fixtures (bad must fire, good must stay clean)
  look <local url> [/route …] [--steps <file.mjs>] [--sizes 390x844,1440x900]
                                 Screenshot the running app with a browser already on this machine
  look done --notes <text> [--accept <reason>] | look record <image…> | look skip --reason <text> | look
                                 Close the look after opening the pictures; verify waits for it
Agents
  sync [--check]                 Generate agent adapters (AGENTS.md block, CLAUDE.md, skills, scoped rules, hooks)
  hook <pre-tool|post-tool|session-start|stop> --agent <id>
                                 Agent hook entry point (JSON on stdin)
  policy <path> [--write] | --cmd "<command>"
                                 Explain a protected-path or command decision
  skills [--json]                Adopted third-party skills: role, scope, content check
  skills scan <name|dir>         What a reviewer must see before agreeing to a skill (offline)
  skills adopt <name> --role <r> --why <text> --applies <scope> --when <text>
        [--yields <ids>] [--audit <text>] [--by <who>] [--accept <reason>] | skills decline <name> --why <text>
                                 Record the user's decision and pin the reviewed content
Maintenance
  doctor [--json]                Health report + maturity score
  budget                         Token budget report (entry file, skills, rules per component)
  new <adr|plan|skill|guard|rule> <name> [--title t] [--level MUST] [--scope s] [--file f]
  install-hooks                  Point git at .githooks/ (run once per clone)
  version | help
`;

async function main() {
  const [cmd = "help", ...rest] = process.argv.slice(2);
  const { positional, flags } = parseArgs(rest);
  if (flags.help || cmd === "help" || cmd === "--help" || cmd === "-h") {
    process.stdout.write(HELP);
    return 0;
  }
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) {
    console.error(`harness requires Node.js >= 18 (found ${process.versions.node})`);
    return 1;
  }
  const ctx = loadContext({ root: flags.root });
  const toRoot = (p) => {
    const abs = path.resolve(process.cwd(), p);
    const r = path.relative(ctx.root, abs);
    return normalizePath(r.startsWith("..") || path.isAbsolute(r) ? path.relative(canonical(ctx.root), canonical(abs)) : r);
  };

  switch (cmd) {
    case "version": {
      console.log(readText(path.join(ctx.harnessDir, "VERSION"))?.trim() || "unknown");
      return 0;
    }
    case "status": {
      process.stdout.write(renderStatus(ctx).text);
      return 0;
    }
    case "skills":
      return skillsCommand(ctx, positional, flags);
    case "look":
      return lookCommand(ctx, positional, flags).catch((e) => {
        if (e.usage) throw e;
        console.error(`${c.red("✖")} ${e.message}`);
        return 1;
      });
    case "rules-for": {
      const { rules } = loadRules(ctx);
      annotateYields(rules, ctx);
      if (flags.id) {
        const ids = String(flags.id).split(",").map((s) => s.trim().toUpperCase());
        const found = rules.filter((r) => ids.includes(r.id));
        for (const id of ids) if (!found.some((r) => r.id === id)) console.error(`${c.yellow("⚠")} no rule ${id}`);
        process.stdout.write(found.map((r) => renderRule(r)).join("\n"));
        return found.length ? 0 : 1;
      }
      if (!positional.length) throw usage("rules-for <path…> | rules-for --id <ID[,ID…]>");
      const paths = positional.map(toRoot);
      const matched = rulesFor(paths, rules, ctx.config);
      if (flags.json) {
        console.log(JSON.stringify(matched.map(({ id, level, title, scope, verify, refs, body, file }) => ({ id, level, title, scope, verify, refs, body, file })), null, 2));
        return 0;
      }
      process.stdout.write(renderRulesFor(paths, matched, ctx.config, { full: Boolean(flags.full), skills: skillsForPaths(ctx, paths) }).text);
      return 0;
    }
    case "check": {
      const r = await runCheck(ctx);
      for (const e of r.errors) console.log(`${c.red("✖")} ${c.bold(e.file)} ${e.message}`);
      for (const w of r.warnings) console.log(`${c.yellow("⚠")} ${c.bold(w.file)} ${w.message}`);
      console.log(`${r.ok ? c.green("PASS") : c.red("FAIL")} check — ${r.errors.length} error(s), ${r.warnings.length} warning(s) · ${r.counts.rules} rules · ${r.counts.guards} guards · ${r.counts.skills} skills${r.counts.adopted ? ` + ${r.counts.adopted} adopted` : ""}`);
      return r.ok ? 0 : 1;
    }
    case "eval": {
      const { guards, errors } = await loadGuards(ctx);
      for (const e of errors) console.log(`${c.red("✖")} ${e.file} ${e.message}`);
      const list = flags.all ? [...guards.values()] : enabledGuards(guards, ctx.config);
      const results = runEvals(ctx, list);
      for (const r of results.filter((x) => !x.ok || flags.verbose)) console.log(`${r.ok ? c.green("✔") : c.red("✖")} ${r.guard}${r.case ? ` · ${r.case}` : ""} ${r.message || ""}`);
      const failed = results.filter((x) => !x.ok).length + errors.length;
      console.log(`${failed ? c.red("FAIL") : c.green("PASS")} eval — ${results.length - results.filter((x) => !x.ok).length}/${results.length} fixture case(s) · ${list.length} guard(s)`);
      return failed ? 1 : 0;
    }
    case "guard":
      return guardCommand(ctx, positional.map(toRoot), flags);
    case "verify": {
      const base = flags.base || ciBase(ctx);
      const builtins = {
        check: async () => {
          const t = Date.now();
          const r = await runCheck(ctx);
          return { ok: r.ok, ms: Date.now() - t, summary: `${r.errors.length} error(s), ${r.warnings.length} warning(s)`, details: r.errors.map((e) => `  ${c.red("✖")} ${e.file} ${e.message}`).join("\n") };
        },
        guard: async ({ changed }) => {
          const t = Date.now();
          const code = await guardCommand(ctx, [], { ...(changed && isGitRepo(ctx.root) ? { changed: base || true } : {}), base: flags.ci ? base : undefined, ci: flags.ci, quietPass: true });
          return { ok: code === 0, ms: Date.now() - t, summary: code === 0 ? "no new findings" : "new findings (see above)" };
        },
        // needs a person or an agent with eyes: pipelines have neither
        look: async () => (flags.ci ? { ok: true, summary: "not run in CI" } : lookStatus(ctx)),
        eval: async () => {
          const { guards } = await loadGuards(ctx);
          const res = runEvals(ctx, enabledGuards(guards, ctx.config));
          const bad = res.filter((x) => !x.ok);
          return { ok: !bad.length, summary: `${res.length - bad.length}/${res.length} cases`, details: bad.map((b) => `  ${c.red("✖")} ${b.guard} ${b.case || ""} ${b.message}`).join("\n") };
        },
      };
      const r = await runVerify(ctx, builtins, { fast: flags.fast, component: flags.component, changed: flags.changed, base, bail: flags.bail });
      return r.ok ? 0 : 1;
    }
    case "sync": {
      const { rules } = loadRules(ctx);
      const r = runSync(ctx, rules, { check: Boolean(flags.check) });
      for (const e of r.errors) console.log(`${c.red("✖")} ${e}`);
      if (flags.check) {
        for (const f of [...r.changed, ...r.removed]) console.log(`${c.yellow("⚠")} out of date: ${f}`);
        const drift = r.changed.length + r.removed.length;
        console.log(`${drift || r.errors.length ? c.red("FAIL") : c.green("PASS")} sync --check — ${drift} file(s) out of date`);
        return drift || r.errors.length ? 1 : 0;
      }
      for (const f of r.changed) console.log(`${c.green("✔")} wrote ${f}`);
      for (const f of r.removed) console.log(`${c.dim("−")} removed ${f}`);
      console.log(`sync — ${r.changed.length} written, ${r.removed.length} removed${r.errors.length ? `, ${r.errors.length} error(s)` : ""}`);
      return r.errors.length ? 1 : 0;
    }
    case "hook": {
      const event = positional[0];
      const stdin = await readStdin();
      const deps = {
        guardFiles: async (rels) => {
          const { guards } = await loadGuards(ctx);
          const list = enabledGuards(guards, ctx.config).filter((g) => typeof g.scan === "function");
          const { findings } = runGuards(ctx, list, rels);
          return classify(findings, loadBaseline(ctx), rels).findings;
        },
        rulesFor: (rels) => rulesFor(rels, annotateYields(loadRules(ctx).rules, ctx), ctx.config),
        renderRules: (rels, rules) => renderRulesFor(rels, rules, ctx.config, { header: true, skills: skillsForPaths(ctx, rels) }).text,
      };
      const res = await runHook(ctx, event, flags.agent, stdin, deps);
      if (res.stdout) process.stdout.write(res.stdout.endsWith("\n") ? res.stdout : res.stdout + "\n");
      if (res.stderr) process.stderr.write(res.stderr + "\n");
      return res.exitCode;
    }
    case "policy": {
      const policy = loadPolicy(ctx);
      if (flags.cmd) {
        const r = decideCommand(ctx, policy, flags.cmd, process.cwd());
        console.log(`${r.decision.toUpperCase()}${r.hits.length ? "\n" + r.hits.map((h) => `  - [${h.decision}] ${h.id}: ${h.reason}`).join("\n") : ""}`);
        return r.decision === "allow" ? 0 : r.decision === "ask" ? 1 : 2;
      }
      if (!positional.length) throw usage("policy <path> [--write] | --cmd \"<command>\"");
      let worst = 0;
      for (const p of positional) {
        const op = flags.write ? "write" : flags.read ? "read" : null;
        for (const o of op ? [op] : ["read", "write"]) {
          const r = decidePath(ctx, policy, p, o, process.cwd());
          console.log(`${o.padEnd(5)} ${r.decision.toUpperCase().padEnd(5)} ${p}${r.reason ? c.dim(`  — ${r.reason}`) : ""}`);
          worst = Math.max(worst, r.decision === "deny" ? 2 : r.decision === "ask" ? 1 : 0);
        }
      }
      return worst;
    }
    case "doctor": {
      const r = await runDoctor(ctx);
      if (flags.json) {
        console.log(JSON.stringify(r, null, 2));
        return r.ok ? 0 : 1;
      }
      for (const d of Object.keys(DIMENSIONS)) {
        console.log(`\n${c.bold(`${DIMENSIONS[d]}`)}  ${c.blue(`${r.score[d]}/4`)}`);
        for (const i of r.items.filter((x) => x.dimension === d)) {
          const icon = i.ok ? c.green("✔") : i.severity === "error" ? c.red("✖") : i.severity === "info" ? c.dim("·") : c.yellow("⚠");
          console.log(`  ${icon} ${i.label}${!i.ok && i.fix ? c.dim(` → ${i.fix}`) : ""}`);
        }
      }
      console.log(`\nMaturity ${c.bold(`${r.overall}/4`)} · ${r.ok ? c.green("no blocking problems") : c.red("blocking problems found")}`);
      return r.ok ? 0 : 1;
    }
    case "budget":
      return budgetCommand(ctx);
    case "new": {
      const [kind, ...nameParts] = positional;
      if (!kind || !nameParts.length) throw usage("new <adr|plan|skill|guard|rule> <name>");
      const file = newArtifact(ctx, kind, nameParts.join(" "), flags);
      console.log(`${c.green("✔")} created ${normalizePath(path.relative(process.cwd(), file.split(" (")[0]))}${file.includes(" (") ? " " + file.split(" (")[1].replace(")", "") : ""}`);
      if (kind === "skill" || kind === "rule") console.log(c.dim("Run `harness sync` so agents see it."));
      if (kind === "guard") console.log(c.dim("Write fixtures under harness/evals/, enable the guard in config.json, then `harness eval`."));
      return 0;
    }
    case "install-hooks": {
      if (!isGitRepo(ctx.root)) {
        console.log("Not a git repository — nothing to install.");
        return 0;
      }
      const dir = path.join(ctx.root, ".githooks");
      if (!exists(dir)) {
        console.log("No .githooks/ directory. Re-run the harness-bootstrap scaffold or create it.");
        return 1;
      }
      for (const f of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, f), 0o755);
      git(ctx.root, ["config", "core.hooksPath", ".githooks"], { allowFail: false });
      console.log(`${c.green("✔")} git hooks enabled (core.hooksPath=.githooks)`);
      return 0;
    }
    default:
      console.error(`Unknown command "${cmd}".\n`);
      process.stdout.write(HELP);
      return 1;
  }
}

const LOOK_FOR = `Open every picture listed, then answer for each screen:
  1. What does the eye land on first? Is it what the person came to do?
  2. Does it look like this product — palette, type and signature of the direction — or like a template?
  3. Are states readable at a glance (paid or overdue, waiting or done), without reading every line?
  4. Is space used on the desktop size, and is everything reachable on the phone size?
  5. What looks broken, cramped, empty or misaligned?`;

async function lookCommand(ctx, positional, flags) {
  const [first, ...more] = positional;
  const text = (k) => (typeof flags[k] === "string" ? flags[k].trim() : "");
  const show = (r) => {
    const { fresh, same } = toOpen(ctx, r.shots);
    for (const s of fresh) console.log(`  ${s.file}${s.cut ? c.dim("  (page continues below; in a steps file: shot(name, { top: 1700 }))") : ""}`);
    if (same.length) {
      const names = [...new Set(same.map((s) => s.screen))].join(", ");
      console.log(c.dim(`  ${same.length} identical to pictures already opened, no need to open again: ${names}`));
    }
    if (!fresh.length) console.log("Nothing looks different. If you changed a screen, it is not in these pictures: capture it.");
    for (const f of r.findings) console.log(`${c.yellow("⚠")} ${f.where}: ${f.kind === "console" ? "console error: " : ""}${f.text}`);
  };
  if (!first) {
    const s = lookStatus(ctx);
    console.log(`${s.ok ? c.green("✔") : c.red("✖")} look — ${s.summary}${s.details ? `\n${s.details}` : ""}`);
    return s.ok ? 0 : 1;
  }
  if (first === "done") {
    const r = finish(ctx, { notes: text("notes"), accept: text("accept") });
    console.log(`${c.green("✔")} look closed — ${r.shots.length} screenshot(s) judged`);
    return 0;
  }
  if (first === "skip") {
    skip(ctx, text("reason"));
    console.log(`${c.yellow("⚠")} recorded: the screens were not seen. Say so when you report this work.`);
    return 0;
  }
  if (first === "record") {
    if (!more.length) throw usage("look record <image…>");
    show(record(ctx, more.map((f) => path.resolve(f))));
    console.log(LOOK_FOR);
    return 0;
  }
  const viewports = text("sizes") ? text("sizes").split(",").map((s) => /^\s*(\d{3,4})x(\d{3,4})\s*$/.exec(s)).map((m) => (m ? { width: Number(m[1]), height: Number(m[2]) } : null)) : VIEWPORTS;
  if (viewports.includes(null)) throw usage("look <local url> --sizes 390x844,1440x900");
  let r;
  try {
    r = await capture(ctx, { url: first, routes: more, steps: text("steps"), viewports });
  } catch (e) {
    if (!e.noBrowser) throw e;
    console.error(`${c.red("✖")} ${e.message}`);
    console.error("Options: point HARNESS_BROWSER at a Chromium-based browser; take the pictures with another tool and run `harness look record <image…>`;\nask the user before downloading one (`npx playwright install chromium-headless-shell`); or `harness look skip --reason \"<why>\"`.");
    return 1;
  }
  console.log(`${r.shots.length} picture(s):`);
  show(r);
  console.log(`\n${LOOK_FOR}\n\nFix what you find and look again. When it holds up: harness look done --notes "<what you saw and changed>"`);
  return 0;
}

function skillsCommand(ctx, positional, flags) {
  const [action = "list", name] = positional;
  const list = (v) => String(v === true || v == null ? "" : v).split(",").map((s) => s.trim()).filter(Boolean);
  const text = (k) => (typeof flags[k] === "string" ? flags[k].trim() : "");
  if (action === "list") {
    const set = loadSkillset(ctx);
    const rows = set.skills.map((s) => ({ name: s.name, role: s.role, components: componentsOf(s, ctx.config), loadWhen: s.loadWhen, yields: s.yields, source: s.source || null, commit: s.reviewed?.commit || null, problem: integrityProblem(ctx, s) }));
    if (flags.json) console.log(JSON.stringify({ skills: rows, declined: set.declined }, null, 2));
    else {
      for (const r of rows) console.log(`${r.problem ? c.red("✖") : c.green("✔")} ${c.bold(r.name)} ${r.role} · ${r.components.join(", ") || "no component"} · ${r.source || "unknown source"}${r.commit ? `@${r.commit.slice(0, 12)}` : ""}${r.problem ? `\n    ${r.problem}` : ""}`);
      for (const [n, why] of Object.entries(set.declined)) console.log(c.dim(`− ${n} declined: ${why}`));
      if (!rows.length) console.log("No adopted skills. See the skill harness-evolve, \"Adopt a third-party skill\".");
    }
    return rows.some((r) => r.problem) ? 1 : 0;
  }
  if (action === "scan") {
    if (!name) throw usage("skills scan <name|dir>");
    const inStore = path.join(ctx.root, SKILL_STORE, name);
    const dir = exists(path.join(inStore, "SKILL.md")) ? inStore : path.resolve(name);
    if (!exists(path.join(dir, "SKILL.md"))) throw new Error(`no SKILL.md in ${SKILL_STORE}/${name} or ${name}`);
    const r = scanSkill(dir);
    if (flags.json) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`${c.bold(r.name)} — ${r.files} file(s), ${Math.ceil(r.bytes / 1024)} KB · license: ${r.license || "not stated"}\n${r.description}`);
      for (const f of r.findings) console.log(`${f.level === "stop" ? c.red("✖ stop") : c.yellow("· note")} ${f.file}:${f.line} ${f.message}`);
      if (r.hosts.length) console.log(`links to: ${r.hosts.slice(0, 20).join(", ")}${r.hosts.length > 20 ? " …" : ""}`);
      console.log(r.stops ? c.red(`${r.stops} finding(s) need the user's decision.`) : "Nothing that needs a decision was found. Read SKILL.md too: a scan does not judge what the text asks for.");
    }
    return r.stops ? 1 : 0;
  }
  if (action === "decline") {
    if (!name || !text("why")) throw usage('skills decline <name> --why "<reason>"');
    saveSkillset(ctx, { declined: { [name]: text("why") } });
    console.log(`${c.green("✔")} recorded: ${name} declined`);
    return 0;
  }
  if (action === "adopt") {
    // the approval rule of the command policy looks for these two words together
    if (process.argv[3] !== "adopt") throw usage("skills adopt <name> …, with the options after the name");
    const data = { role: text("role"), why: text("why"), appliesTo: list(flags.applies), loadWhen: text("when"), yields: list(flags.yields), audit: text("audit"), by: text("by"), accept: text("accept") };
    if (!name || !data.role || !data.why || !data.appliesTo.length || !data.loadWhen) throw usage('skills adopt <name> --role <role> --why "<reason>" --applies <scope[,scope]> --when "<moment>"');
    const entry = buildEntry(ctx, name, data);
    saveSkillset(ctx, { skills: { [name]: entry } });
    const { errors } = checkSkillset(ctx, loadRules(ctx).rules, loadSkills(ctx).skills.map((s) => s.name));
    for (const e of errors) console.log(`${c.red("✖")} ${c.bold(e.file)} ${e.message}`);
    console.log(`${c.green("✔")} ${name} recorded in ${ctx.harnessRel}/skillset.json (content ${entry.reviewed.hash.slice(0, 12)}). Run \`harness sync\` so every agent sees it.`);
    return errors.length ? 1 : 0;
  }
  throw usage("skills [list | scan <name|dir> | adopt <name> … | decline <name> …]");
}

function ciBase(ctx) {
  if (process.env.HARNESS_BASE) return process.env.HARNESS_BASE;
  if (process.env.GITHUB_BASE_REF) return `origin/${process.env.GITHUB_BASE_REF}`;
  if (process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME) return `origin/${process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME}`;
  return undefined;
}

async function guardCommand(ctx, paths, flags) {
  const { guards, errors } = await loadGuards(ctx);
  for (const e of errors) console.error(`${c.red("✖")} ${e.file} ${e.message}`);
  const list = enabledGuards(guards, ctx.config, flags.only ? String(flags.only).split(",") : null);
  let files;
  let read;
  let scope = null;
  if (flags.staged) {
    files = stagedFiles(ctx.root);
    read = (rel) => stagedContent(ctx.root, rel);
    scope = files;
  } else if (flags.changed) {
    files = changedFiles(ctx.root, flags.changed === true ? undefined : flags.changed);
    scope = files;
  } else if (paths.length) {
    const all = listFiles(ctx.root);
    files = all.filter((f) => paths.some((p) => f === p || f.startsWith(p.replace(/\/$/, "") + "/") || p === "" || p === "."));
    scope = files;
  } else files = listFiles(ctx.root);
  const allFiles = flags.staged || flags.changed || paths.length ? files : files;
  const { findings, crashes } = runGuards(ctx, list, files, { read, project: true, allFiles, base: flags.base });
  const baseline = loadBaseline(ctx);

  if (flags["update-baseline"]) {
    if (scope) {
      console.error("--update-baseline needs a full scan (no paths, --staged or --changed).");
      return 1;
    }
    const nb = nextBaseline(findings, baseline, { allowGrowth: Boolean(flags["allow-growth"]) });
    if (!nb.ok) {
      console.error(`${c.red("✖")} refusing to grow the baseline (${nb.growth.reduce((s, g) => s + g.added, 0)} new finding(s)). Fix them, or a human may run with --allow-growth.`);
      for (const g of nb.growth.slice(0, 20)) console.error(`  + ${g.file} ${g.guard}: ${g.message}`);
      return 1;
    }
    saveBaseline(ctx, nb.baseline);
    console.log(`${c.green("✔")} baseline updated: ${nb.baseline.total} accepted finding(s)`);
    return 0;
  }

  const { fixed } = classify(findings, baseline, scope);
  const summary = guardSummary(findings, fixed, { files: files.filter((f) => !isBootstrapSkill(f)).length, guards: list.length });
  let failed = summary.newErrors > 0 || crashes.length > 0 || (flags.strict && summary.newWarnings > 0);
  let growthMsg = "";
  if (flags.ci && flags.base) {
    const g = baselineGrowthSince(ctx, flags.base);
    if (g && g.after > g.before && !process.env.HARNESS_ALLOW_BASELINE_GROWTH) {
      failed = true;
      growthMsg = `${c.red("✖")} baseline grew from ${g.before} to ${g.after} relative to ${flags.base} (set HARNESS_ALLOW_BASELINE_GROWTH=1 in CI to accept, with review).`;
    }
  }
  const format = flags.format || "text";
  if (format === "json") console.log(JSON.stringify({ summary, findings: flags["all-findings"] ? findings : findings.filter((f) => f.status === "new"), fixed, crashes }, null, 2));
  else if (format === "sarif") {
    const version = readText(path.join(ctx.harnessDir, "VERSION"))?.trim() || "0.0.0";
    const out = renderSarif(flags["all-findings"] ? findings : findings, guards, version);
    if (flags.out) fs.writeFileSync(path.resolve(flags.out), JSON.stringify(out, null, 2));
    else console.log(JSON.stringify(out, null, 2));
  } else if (!(flags.quietPass && !failed && !summary.newWarnings)) {
    console.log(renderGuardText(findings, fixed, summary, { showBaselined: Boolean(flags["all-findings"]), crashes }));
  }
  if (growthMsg) console.log(growthMsg);
  return failed ? 1 : 0;
}

async function budgetCommand(ctx) {
  const { config } = ctx;
  let over = false;
  const entry = config.agents?.entry || "AGENTS.md";
  const et = estimateTokens(readText(path.join(ctx.root, entry)) || "");
  const eb = config.agents?.entryBudgetTokens || 1200;
  over ||= et > eb;
  console.log(`${et > eb ? c.red("✖") : c.green("✔")} ${entry}: ~${et} / ${eb} tokens (always loaded)`);
  const { skills } = loadSkills(ctx);
  for (const s of skills) {
    const t = estimateTokens(readText(s.file) || "");
    console.log(`${t > 5000 ? c.yellow("⚠") : c.green("✔")} skill ${s.name}: ~${t} tokens (loaded on demand)`);
  }
  for (const s of loadSkillset(ctx).skills) {
    const t = estimateTokens(readText(path.join(ctx.root, SKILL_STORE, s.name, "SKILL.md")) || "");
    console.log(`${t > 5000 ? c.yellow("⚠") : c.green("✔")} adopted skill ${s.name}: ~${t} tokens (loaded on demand)`);
  }
  const { rules } = loadRules(ctx);
  const files = listFiles(ctx.root);
  const rb = config.rules?.budgetTokens || 1500;
  for (const comp of config.components || []) {
    const prefix = comp.path === "." ? "" : comp.path.replace(/\/$/, "") + "/";
    let sample = files.filter((f) => f.startsWith(prefix)).slice(0, 400);
    if (!sample.length) sample = [`${prefix}src/index.ts`, `${prefix}src/main.py`]; // greenfield: synthetic paths
    let worst = { tokens: 0, file: "-" };
    for (const f of sample) {
      const matched = rulesFor([f], rules, config);
      const t = renderRulesFor([f], matched, config, { full: true }).tokens;
      if (t > worst.tokens) worst = { tokens: t, file: f };
    }
    if (worst.file === "-") continue;
    const served = renderRulesFor([worst.file], rulesFor([worst.file], rules, config), config, {});
    const tooBig = served.tokens > rb * 1.5; // bodies within budget + bounded title/ID lists
    if (tooBig) over = true;
    console.log(`${tooBig ? c.red("✖") : c.green("✔")} rules-for ${comp.name}: ~${served.tokens} tokens served (budget ${rb}; ${served.shown} bodies, ${served.summarized} listed) · ~${worst.tokens} if all bodies were printed`);
  }
  return over ? 1 : 0;
}

function usage(text) {
  const e = new Error(`usage: harness ${text}`);
  e.usage = true;
  return e;
}

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve("");
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (data += d));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}

// exitCode (not process.exit) so piped stdout is fully flushed before the process ends.
main().then(
  (code) => {
    process.exitCode = code ?? 0;
  },
  (err) => {
    console.error(err.usage ? err.message : `harness: ${err.stack || err.message}`);
    process.exitCode = err.usage ? 64 : 1;
  },
);
