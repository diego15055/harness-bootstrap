// End-to-end: detect → scaffold → check / guard / eval / hooks / sync / upgrade on throwaway repos.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpDir, write, gitInit, harness, scaffold, detectCli, run, ROOT } from "./helpers.mjs";

const PLAN = path.join(ROOT, "tests/fixtures/plan-greenfield.json");
const hookJson = (root, agent, event, payload) => {
  const r = harness(root, ["hook", event, "--agent", agent], { input: JSON.stringify({ cwd: root, ...payload }) });
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
};

test("greenfield: install, check, hooks, sync idempotency, upgrade", { timeout: 240_000 }, () => {
  const root = tmpDir("hb-gf-");
  gitInit(root);
  const r = scaffold(["--plan", PLAN, "--root", root]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS scaffold/);

  for (const f of ["AGENTS.md", "CLAUDE.md", "harness/config.json", "harness/bin/harness.mjs", "harness/rules/project.md", "docs/adr/0001-adopt-agent-harness.md", ".github/workflows/harness.yml", ".claude/settings.json", ".codex/hooks.json", ".cursor/hooks.json", ".githooks/pre-commit"]) {
    assert.ok(fs.existsSync(path.join(root, f)), `missing ${f}`);
  }
  const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
  assert.ok(agents.length / 4 < 1200, "AGENTS.md over the entry budget");
  assert.equal(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8").includes("@AGENTS.md"), true);

  // CI workflow keeps GitHub expressions and pins every action by SHA
  const wf = fs.readFileSync(path.join(root, ".github/workflows/harness.yml"), "utf8");
  assert.match(wf, /\$\{\{ github\.event\.pull_request\.base\.sha/);
  for (const m of wf.matchAll(/uses:\s*([^\s#]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `unpinned action ${m[1]}`);
  assert.doesNotMatch(wf, /\{\{ci\./);

  assert.equal(harness(root, ["check"]).code, 0);
  assert.equal(harness(root, ["eval"]).code, 0);

  // rules-for: the project rule first, the ai-llm pack not in front for a non-LLM path
  const rf = harness(root, ["rules-for", "services/api/src/application/start-repair.ts"]).stdout;
  const first = /^### (\S+)/m.exec(rf)?.[1];
  assert.equal(first, "DOM-QUOTE-01");
  assert.doesNotMatch(rf.split("## Also applies")[0], /### AI-LLM-/);
  assert.match(harness(root, ["rules-for", "--id", "SEC-SECRET-01"]).stdout, /### SEC-SECRET-01/);

  // hooks: deny secrets and engine edits; post-edit guards catch an injected issue
  assert.equal(hookJson(root, "claude", "pre-tool", { session_id: "s", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "cat .env" } }).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(hookJson(root, "codex", "pre-tool", { session_id: "s", tool_name: "shell", tool_input: { command: ["bash", "-lc", "git push --force"] } }).hookSpecificOutput.permissionDecision, "deny");
  write(root, { "services/api/src/domain/q.ts": 'export const q = (id: string) => db.query("SELECT * FROM t WHERE id = " + id);\n' });
  const post = hookJson(root, "claude", "post-tool", { session_id: "s", hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: path.join(root, "services/api/src/domain/q.ts") } });
  assert.equal(post.decision, "block");
  assert.match(post.reason, /sql-injection/);
  fs.rmSync(path.join(root, "services/api/src/domain/q.ts"));

  // sync is idempotent
  const again = harness(root, ["sync"]);
  assert.match(again.out, /0 written/);

  // upgrade: managed engine files refreshed, project edits to pack rules kept
  const pack = path.join(root, "harness/rules/security.md");
  fs.writeFileSync(pack, fs.readFileSync(pack, "utf8").replace("Never commit secret material", "Never commit secret material (edited)"));
  fs.writeFileSync(path.join(root, "harness/lib/glob.mjs"), "// tampered\n");
  const up = scaffold(["--upgrade", "--root", root]);
  assert.equal(up.code, 0, up.out);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "harness/lib/glob.mjs"), "utf8"), /tampered/);
  assert.match(fs.readFileSync(pack, "utf8"), /\(edited\)/);
  assert.equal(harness(root, ["check"]).code, 0);
});

test("brownfield: detect, baseline ratchet, legacy migration", { timeout: 240_000 }, () => {
  const root = tmpDir("hb-bf-");
  gitInit(root);
  write(root, {
    "package.json": { name: "shop", private: true, workspaces: ["apps/*", "services/*"] },
    "apps/web/package.json": { name: "web", dependencies: { react: "19.0.0", next: "15.0.0" }, scripts: { lint: "eslint .", test: "vitest run" } },
    "apps/web/src/app/page.tsx": "export default function Page() { return <main>hi</main>; }\n",
    "services/api/package.json": { name: "api", dependencies: { fastify: "5.0.0", pg: "8.0.0" }, scripts: { test: "vitest run" } },
    "services/api/src/routes/users.ts": 'export const find = (db: any, id: string) => db.query("SELECT * FROM users WHERE id = " + id);\n',
    "services/api/src/server.ts": 'import Fastify from "fastify";\nexport const app = Fastify();\n',
    "harness/guards/my-guard.mjs": "export default {};\n",
    "harness/rules/README.md": "legacy\n",
  });
  run("git", ["add", "-A"], { cwd: root });

  const det = detectCli(["--root", root]);
  assert.equal(det.code, 0, det.out);
  const inv = JSON.parse(det.stdout);
  const byName = Object.fromEntries(inv.components.map((c) => [c.name, c]));
  assert.equal(byName.web?.archetype, "web-frontend");
  assert.equal(byName.api?.archetype, "backend-service");
  assert.equal(inv.harness.legacy, true);
  assert.equal(inv.flags.sql.value, true);

  const draft = detectCli(["--root", root, "--format", "plan"]);
  assert.equal(draft.code, 0, draft.out);
  const plan = JSON.parse(draft.stdout);
  assert.equal(plan.mode, "brownfield");
  assert.ok(plan.brief.answers.some((a) => a.origin === "detected"));
  plan.project.name = "shop";
  plan.agents = { enabled: ["claude", "gemini"] };
  plan.ci = { provider: "none" };
  const planFile = path.join(root, "..", `${path.basename(root)}-plan.json`);
  fs.writeFileSync(planFile, JSON.stringify(plan));

  const refused = scaffold(["--plan", planFile, "--root", root]);
  assert.notEqual(refused.code, 0, "legacy harness must require --migrate-legacy");

  const r = scaffold(["--plan", planFile, "--root", root, "--migrate-legacy"]);
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.readdirSync(path.join(root, "harness/.legacy")).length === 1);

  // the pre-existing SQL concatenation is baselined, not blocking …
  assert.equal(harness(root, ["guard"]).code, 0);
  const base = JSON.parse(fs.readFileSync(path.join(root, "harness/baseline.json"), "utf8"));
  assert.ok(Object.values(base.entries).some((e) => e.guard === "sql-injection"));
  // … but a new one fails, and the baseline refuses to grow
  write(root, { "services/api/src/routes/orders.ts": 'export const o = (db: any, id: string) => db.query("SELECT * FROM orders WHERE id = " + id);\n' });
  assert.notEqual(harness(root, ["guard"]).code, 0);
  assert.notEqual(harness(root, ["guard", "--update-baseline"]).code, 0);

  // CI rejects baseline growth relative to the base commit, even when a human forced it locally
  run("git", ["add", "harness/baseline.json"], { cwd: root });
  const commit = run("git", ["commit", "-qm", "baseline"], { cwd: root });
  if (commit.code !== 0) return; // a machine-level commit hook refused: skip the CI half rather than bypass it
  assert.equal(harness(root, ["guard", "--update-baseline", "--allow-growth"]).code, 0);
  const ci = harness(root, ["guard", "--ci", "--base", "HEAD"]);
  assert.notEqual(ci.code, 0);
  assert.match(ci.out, /baseline grew/);
});
