import { test } from "node:test";
import assert from "node:assert/strict";
import { matchGlob, matchAny, expandBraces, globBase } from "../engine/lib/glob.mjs";

test("double star matches any depth, including zero segments", () => {
  assert.ok(matchGlob("a/b/c.ts", "**/*.ts"));
  assert.ok(matchGlob("c.ts", "**/*.ts"));
  assert.ok(matchGlob("services/api/src/x.ts", "services/api/**"));
  assert.ok(!matchGlob("services/apix/src/x.ts", "services/api/**"));
});

test("single star and question mark stay within a segment", () => {
  assert.ok(matchGlob("src/a.ts", "src/*.ts"));
  assert.ok(!matchGlob("src/x/a.ts", "src/*.ts"));
  assert.ok(matchGlob("a1.md", "a?.md"));
});

test("braces expand, including nested", () => {
  assert.deepEqual(expandBraces("*.{ts,tsx}").sort(), ["*.ts", "*.tsx"]);
  assert.equal(expandBraces("a.{b,{c,d}}").length, 3);
  assert.ok(matchGlob("x/y.test.tsx", "**/*.test.{ts,tsx}"));
});

test("negation is evaluated last-wins", () => {
  assert.ok(matchAny(".env.local", [".env*"]));
  assert.ok(!matchAny(".env.example", [".env*", "!.env.example"]));
});

test("globBase returns the literal prefix", () => {
  assert.equal(globBase("services/api/**/*.ts"), "services/api");
});
