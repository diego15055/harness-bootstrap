import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseRules, validateRules, rulesFor, renderRulesFor } from "../engine/lib/rules.mjs";
import { evalWhen, factsFromConfig } from "../engine/lib/config.mjs";
import { compressIds } from "../engine/lib/sync.mjs";
import { memCtx, ROOT } from "./helpers.mjs";

const SAMPLE = `# Sample

### APP-01 · MUST · Validate input at the boundary
- scope: services/api/**
- verify: guard:sql-injection, review
- refs: OWASP ASVS 5.0 V2

Body of rule one.

### APP-02 · SHOULD · Prefer small modules
- scope: @all
- verify: review

Body two.

### APP-03 · MUST · Tenant from identity
- scope: @server
- verify: review

Body three.
`;

test("parses ID, level, title, metadata and body", () => {
  const { rules, errors } = parseRules(SAMPLE, "sample.md");
  assert.deepEqual(errors, []);
  assert.equal(rules.length, 3);
  const [r] = rules;
  assert.equal(r.id, "APP-01");
  assert.equal(r.level, "MUST");
  assert.equal(r.title, "Validate input at the boundary");
  assert.deepEqual(r.scope, ["services/api/**"]);
  assert.ok(r.verify.includes("guard:sql-injection"));
  assert.match(r.body, /Body of rule one/);
});

test("rejects malformed headings and duplicate IDs", () => {
  const { rules, errors } = parseRules("### bad heading\n- scope: x\n\n### X-01 · MUST · A\n- scope: a\n\nb\n\n### X-01 · MUST · B\n- scope: a\n\nb\n");
  const v = validateRules(rules, memCtx());
  assert.ok(errors.length + v.errors.length >= 1, "expected at least one error");
});

test("ranking: targeted MUST before broad rules", () => {
  const { rules } = parseRules(SAMPLE);
  const config = memCtx({ components: [{ name: "api", path: "services/api", archetype: "backend-service" }] }).config;
  const matched = rulesFor(["services/api/src/a.ts"], rules, config);
  assert.equal(matched[0].id, "APP-01");
  assert.ok(matched.findIndex((r) => r.id === "APP-03") < matched.findIndex((r) => r.id === "APP-02"));
});

test("render respects budget and lists the rest", () => {
  const many = Array.from({ length: 60 }, (_, i) => `### BIG-${String(i + 1).padStart(2, "0")} · MUST · Rule number ${i + 1}\n- scope: **\n- verify: review\n\n${"word ".repeat(80)}\n`).join("\n");
  const { rules } = parseRules(many);
  const ctx = memCtx({ rules: { budgetTokens: 600 } });
  const matched = rulesFor(["src/x.ts"], rules, ctx.config);
  const out = renderRulesFor(["src/x.ts"], matched, ctx.config, {}).text;
  assert.ok(out.length / 4 < 1200, `output too large: ~${Math.round(out.length / 4)} tokens`);
  assert.match(out, /BIG-60/);
});

test("when expressions: AND, OR, NOT", () => {
  const facts = factsFromConfig({ project: { tier: "commercial" }, components: [{ archetype: "backend-service", stack: ["node"] }], flags: { sql: true, pii: false, auth: "oidc", compliance: ["lgpd"] } });
  assert.ok(evalWhen("archetype:backend-service,flag:sql", facts));
  assert.ok(!evalWhen("archetype:backend-service,flag:pii", facts));
  assert.ok(evalWhen("flag:pii|compliance:lgpd", facts));
  assert.ok(evalWhen("!archetype:game", facts));
  assert.ok(evalWhen("auth:oidc", facts));
  assert.ok(!evalWhen("auth:none", facts));
});

test("compressIds groups consecutive numbers", () => {
  assert.equal(compressIds(["CORE-01", "CORE-02", "CORE-03", "AIDEV-01", "AIDEV-03", "AIDEV-04"]), "CORE-01–03 · AIDEV-01, 03–04");
});

test("every shipped pack parses and validates", () => {
  const dir = path.join(ROOT, "packs/rules");
  const all = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const { rules, errors } = parseRules(fs.readFileSync(path.join(dir, f), "utf8"), f);
    assert.deepEqual(errors, [], `${f}: ${JSON.stringify(errors)}`);
    all.push(...rules);
  }
  const ids = all.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate rule IDs across packs");
  assert.ok(all.length > 250, `expected >250 rules, got ${all.length}`);
  for (const r of all) assert.ok(r.tier, `${r.id} has no tier`);
});
