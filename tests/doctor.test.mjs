import { test } from "node:test";
import assert from "node:assert/strict";
import { layerChecks } from "../engine/lib/doctor.mjs";

const SERVER_LAYERS = [
  { name: "api", path: "src/api", mayImport: ["domain"] },
  { name: "domain", path: "src/domain", mayImport: [] },
];

function run(tier, components, activeIds = ["layers"]) {
  const items = [];
  const add = (dimension, ok, label, fix = "", severity = "warning") => items.push({ dimension, ok: Boolean(ok), label, fix, severity: ok ? "ok" : severity });
  layerChecks({ project: { tier }, components }, new Set(activeIds), add);
  return items;
}

test("doctor asks commercial components of a layered archetype to declare layers", () => {
  const items = run("commercial", [
    { name: "api", archetype: "backend-service", stack: ["typescript"] },
    { name: "web", archetype: "web-frontend", stack: ["typescript"], layers: [{ name: "kit", path: "src/kit", mayImport: [] }] },
    { name: "infra", archetype: "infra", stack: ["terraform"] },
    { name: "sdk", archetype: "library", stack: ["typescript"] },
  ]);
  const failing = items.filter((i) => !i.ok);
  assert.deepEqual(failing.map((i) => i.label), [
    "component api: no layers declared (commercial tier, backend-service)",
    "component web: a single layer declared (commercial tier, web-frontend)",
  ]);
  assert.ok(failing.every((i) => i.severity === "warning" && /harness\/README\.md/.test(i.fix)));
});

test("doctor accepts declared layers and stays quiet at mvp", () => {
  assert.ok(run("critical", [{ name: "api", archetype: "backend-service", stack: ["go"], layers: SERVER_LAYERS }]).every((i) => i.ok));
  assert.deepEqual(run("mvp", [{ name: "api", archetype: "backend-service", stack: ["go"] }]), []);
});

test("doctor does not ask for layers the guard cannot parse", () => {
  const items = run("commercial", [{ name: "ios", archetype: "mobile-app", stack: ["swift", "swiftui"] }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].ok, true);
  assert.match(items[0].label, /not parsed for swift\/swiftui/);
});

test("doctor flags declared layers while the layers guard is off", () => {
  const items = run("mvp", [{ name: "api", archetype: "backend-service", stack: ["python"], layers: SERVER_LAYERS }], ["secrets"]);
  assert.deepEqual(items.map((i) => [i.label, i.ok]), [["layers guard enabled for the declared layers", false]]);
});
