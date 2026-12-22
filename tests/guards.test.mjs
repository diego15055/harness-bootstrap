import { test } from "node:test";
import assert from "node:assert/strict";
import { suppression, classify, nextBaseline, loadGuards, runGuards } from "../engine/lib/guards.mjs";
import { runEvals } from "../engine/lib/check.mjs";
import { memCtx, ROOT } from "./helpers.mjs";
import path from "node:path";

test("inline suppression requires a matching id and a reason", () => {
  const lines = ["// harness-ignore secrets: test fixture key", "const k = 'x';", "// harness-ignore secrets", "const y = 1;"];
  assert.equal(suppression(lines, 2, "secrets"), "ok");
  assert.equal(suppression(lines, 2, "sql-injection"), null);
  assert.equal(suppression(lines, 4, "secrets"), "no-reason");
});

test("suppression accepts several ids", () => {
  const lines = ["x = 1 # harness-ignore weak-crypto, secrets: legacy checksum, not security"];
  assert.equal(suppression(lines, 1, "secrets"), "ok");
});

const f = (fp, file = "a.ts") => ({ guard: "g", file, line: 1, message: "m", fingerprint: fp });

test("baseline classifies known findings and reports fixed ones", () => {
  const baseline = { entries: { A: { guard: "g", file: "a.ts", message: "m", count: 2 }, B: { guard: "g", file: "b.ts", message: "m", count: 1 } } };
  const { findings, fixed } = classify([f("A"), f("A"), f("A"), f("C")], baseline);
  assert.deepEqual(findings.map((x) => x.status), ["baselined", "baselined", "new", "new"]);
  assert.deepEqual(fixed.map((x) => x.fingerprint), ["B"]);
});

test("baseline ratchet refuses growth unless allowed", () => {
  const prev = { entries: { A: { count: 1 } } };
  assert.equal(nextBaseline([f("A"), f("A")], prev).ok, false);
  assert.equal(nextBaseline([f("A"), f("A")], prev, { allowGrowth: true }).ok, true);
  const shrink = nextBaseline([], prev);
  assert.equal(shrink.ok, true);
  assert.equal(shrink.baseline.total, 0);
});

test("every core guard passes its fixtures", async () => {
  const ctx = memCtx({}, ROOT);
  ctx.harnessDir = path.join(ROOT, "engine");
  const { guards, errors } = await loadGuards(ctx);
  assert.deepEqual(errors, []);
  const res = runEvals(ctx, [...guards.values()]);
  assert.ok(res.length > 80, `expected >80 eval cases, got ${res.length}`);
  const failed = res.filter((r) => !r.ok);
  assert.equal(failed.length, 0, JSON.stringify(failed.slice(0, 3), null, 2));
});

async function coreGuards(ids) {
  const ctx = memCtx({}, ROOT);
  ctx.harnessDir = path.join(ROOT, "engine");
  const { guards } = await loadGuards(ctx);
  return { ctx, list: ids.map((id) => guards.get(id)) };
}

// Built at runtime so no secret-shaped literal sits in the repository.
const fakeAwsKey = () => ["AK", "IA", "ABCDEFGHIJKLMNOP"].join("");

test("secrets findings never carry the matched line (it holds the secret)", async () => {
  const { ctx, list } = await coreGuards(["secrets"]);
  const content = `export const key = "${fakeAwsKey()}";\n`;
  const { findings } = runGuards(ctx, list, ["src/a.ts"], { read: () => content });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].snippet, "");
  assert.match(findings[0].fingerprint, /^[0-9a-f]{20}$/);
});

test("hygiene guards skip minified bundles; security guards still scan them", async () => {
  const { ctx, list } = await coreGuards(["debug-artifacts", "suppressions", "secrets"]);
  const bundle = "var a=1;".repeat(400) + `debugger;console.log(a);/* eslint-disable */var k="${fakeAwsKey()}";\n`;
  const { findings } = runGuards(ctx, list, ["src/vendor-bundle.js"], { read: () => bundle });
  assert.deepEqual(findings.map((f) => f.guard), ["secrets"]);
});

test("debug-artifacts leaves CI scripts alone but flags prints in application code", async () => {
  const { ctx, list } = await coreGuards(["debug-artifacts"]);
  const py = "def run(items):\n    print(items)\n";
  const { findings } = runGuards(ctx, list, [".github/scripts/release.py", "app/billing/service.py"], { read: () => py });
  assert.deepEqual(findings.map((f) => [f.file, f.severity]), [["app/billing/service.py", "warning"]]);
});

test("suppressions honours harness-ignore with a reason, like every guard", async () => {
  const { ctx, list } = await coreGuards(["suppressions"]);
  const ts = "// harness-ignore suppressions: generated client, regenerated on every build\n// @ts-nocheck\n// @ts-ignore\nconst a = 1;\n";
  const { findings, suppressed } = runGuards(ctx, list, ["src/client.ts"], { read: () => ts });
  assert.equal(suppressed.length, 1);
  assert.deepEqual(findings.map((f) => f.line), [3]);
});

test("guards skip a copy of the harness-bootstrap skill, and nothing else in the skills folders", async () => {
  const { ctx, list } = await coreGuards(["secrets"]);
  const content = `export const key = "${fakeAwsKey()}";\n`;
  const files = [".agents/skills/harness-bootstrap/tests/a.mjs", ".claude/skills/harness-bootstrap/a.mjs", ".agents/skills/other/a.mjs", "src/skills/harness-bootstrap/a.mjs"];
  let seen;
  const spy = { id: "spy", severity: "error", scanProject: (p) => ((seen = p.files), []) };
  const { findings } = runGuards(ctx, [...list, spy], files, { read: () => content, project: true, allFiles: files });
  assert.deepEqual(findings.map((f) => f.file), files.slice(2));
  assert.deepEqual(seen, files.slice(2), "repository-level guards");
});
