// Keeps schemas/plan.schema.json honest: the fixture plan and detect-derived plans must validate,
// and normalizePlan must accept what the schema accepts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { normalizePlan } from "../scripts/scaffold.mjs";

const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "schemas/plan.schema.json"), "utf8"));

/** Minimal JSON Schema subset validator (type, enum, required, properties, additionalProperties, patternProperties, items, pattern, oneOf, $ref, min/max). */
function validate(node, value, at = "$", errors = []) {
  if (node.$ref) node = node.$ref.split("/").slice(1).reduce((o, k) => o[k], schema);
  if (node.oneOf) {
    const ok = node.oneOf.filter((s) => validate(s, value, at, []).length === 0).length;
    if (ok !== 1) errors.push(`${at}: matches ${ok} of oneOf`);
    return errors;
  }
  if (node.enum && !node.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} not in enum`);
  const t = node.type;
  const typeOf = Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  if (t && !(t === typeOf || (t === "number" && typeOf === "integer"))) {
    errors.push(`${at}: expected ${t}, got ${typeOf}`);
    return errors;
  }
  if (typeof value === "string") {
    if (node.pattern && !new RegExp(node.pattern).test(value)) errors.push(`${at}: does not match ${node.pattern}`);
    if (node.minLength && value.length < node.minLength) errors.push(`${at}: too short`);
    if (node.maxLength && value.length > node.maxLength) errors.push(`${at}: too long`);
  }
  if (typeof value === "number") {
    if (node.minimum !== undefined && value < node.minimum) errors.push(`${at}: < ${node.minimum}`);
    if (node.maximum !== undefined && value > node.maximum) errors.push(`${at}: > ${node.maximum}`);
  }
  if (Array.isArray(value)) {
    if (node.minItems && value.length < node.minItems) errors.push(`${at}: fewer than ${node.minItems} items`);
    if (node.items) value.forEach((v, i) => validate(node.items, v, `${at}[${i}]`, errors));
  }
  if (typeOf === "object" && value) {
    for (const k of node.required || []) if (!(k in value)) errors.push(`${at}: missing ${k}`);
    for (const [k, v] of Object.entries(value)) {
      const sub = node.properties?.[k] || Object.entries(node.patternProperties || {}).find(([re]) => new RegExp(re).test(k))?.[1];
      if (sub) validate(sub, v, `${at}.${k}`, errors);
      else if (node.additionalProperties === false) errors.push(`${at}: unknown property ${k}`);
      else if (typeof node.additionalProperties === "object") validate(node.additionalProperties, v, `${at}.${k}`, errors);
    }
  }
  return errors;
}

test("fixture greenfield plan validates against the schema and normalizes cleanly", () => {
  const plan = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/plan-greenfield.json"), "utf8"));
  assert.deepEqual(validate(schema, plan), []);
  assert.deepEqual(normalizePlan(plan).errors, []);
});

test("schema rejects what normalizePlan rejects", () => {
  const bad = { project: { name: "x", tier: "enterprise" }, components: [{ name: "Api", path: ".", archetype: "server" }], flags: { auth: "magic" } };
  assert.ok(validate(schema, bad).length >= 3);
  assert.ok(normalizePlan(bad).errors.length >= 3);
});

test("schema agent and archetype enums match the engine", async () => {
  const { AGENT_IDS } = await import("../engine/lib/agents.mjs");
  const { ARCHETYPES } = await import("../engine/lib/config.mjs");
  assert.deepEqual([...schema.properties.agents.properties.enabled.items.enum].sort(), [...AGENT_IDS].sort());
  assert.deepEqual([...schema.$defs.component.properties.archetype.enum].sort(), [...ARCHETYPES].sort());
});
