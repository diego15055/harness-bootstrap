import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpDir, write, run, node, gitInit, detectCli, scaffold, ROOT } from "./helpers.mjs";

test("detect suggests layers that describe the folders as they are", { timeout: 60_000 }, () => {
  const root = tmpDir("hb-layers-");
  gitInit(root);
  write(root, {
    "package.json": { name: "clinic", private: true, workspaces: ["apps/*", "services/*"] },
    "apps/web/package.json": { name: "web", dependencies: { react: "19.0.0", next: "15.0.0" } },
    "apps/web/src/app/page.tsx": "export default function Page() { return null; }\n",
    "apps/web/src/components/ui/button.tsx": "export const Button = () => null;\n",
    "apps/web/src/features/booking/form.tsx": "export const Form = () => null;\n",
    "apps/web/src/styles/tokens/colors.ts": "export const colors = {};\n",
    "services/api/package.json": { name: "api", dependencies: { fastify: "5.0.0" } },
    "services/api/src/api/routes.ts": "export const routes = [];\n",
    "services/api/src/domain/slot.ts": "export type Slot = { id: string };\n",
    "services/api/src/repository/slots.ts": "export const slots = [];\n",
  });
  run("git", ["add", "-A"], { cwd: root });

  const draft = detectCli(["--root", root, "--format", "plan"]);
  assert.equal(draft.code, 0, draft.out);
  const plan = JSON.parse(draft.stdout);
  assert.equal(plan.mode, "brownfield");
  const byName = Object.fromEntries(plan.components.map((c) => [c.name, c]));
  assert.deepEqual(byName.web.layers, [
    { name: "features", path: "src/features", mayImport: ["kit", "tokens"] },
    { name: "kit", path: "src/components/ui", mayImport: ["tokens"] },
    { name: "tokens", path: "src/styles/tokens", mayImport: [] },
  ]);
  assert.deepEqual(byName.api.layers, [
    { name: "api", path: "src/api", mayImport: ["infrastructure", "domain"] },
    { name: "infrastructure", path: "src/repository", mayImport: ["domain"] },
    { name: "domain", path: "src/domain", mayImport: [] },
  ]);
});

test("the plan drafted for an empty folder is greenfield, and scaffold accepts it", { timeout: 60_000 }, () => {
  const root = tmpDir("hb-empty-");
  gitInit(root);
  const file = path.join(tmpDir("hb-plan-"), "plan.json");

  const draft = detectCli(["--root", root, "--format", "plan", "--out", file]);
  assert.equal(draft.code, 0, draft.out);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).mode, "greenfield");
  const built = scaffold(["--plan", file, "--root", root]);
  assert.equal(built.code, 0, built.out);
  assert.ok(fs.existsSync(path.join(root, "harness", "config.json")));
});

test("detect ignores a copy of this skill inside the project, but not other skills", { timeout: 60_000 }, () => {
  const files = {
    "package.json": { name: "shop", private: true, dependencies: { fastify: "5.0.0" } },
    "src/server.ts": "export const app = {};\n",
  };
  const skill = (dir) => ({
    [`${dir}/SKILL.md`]: "---\nname: harness-bootstrap\n---\n",
    [`${dir}/package.json`]: { name: "harness-bootstrap", type: "module" },
    [`${dir}/scripts/detect.mjs`]: "export const x = 1;\n",
    [`${dir}/tests/a.test.mjs`]: "export const y = 1;\n",
  });
  const inventory = (extra, git = true) => {
    const root = tmpDir("hb-self-");
    if (git) gitInit(root);
    write(root, { ...files, ...extra });
    if (git) run("git", ["add", "-A"], { cwd: root });
    const r = detectCli(["--root", root]);
    assert.equal(r.code, 0, r.out);
    const inv = JSON.parse(r.stdout);
    return { paths: inv.components.map((c) => c.path), files: inv.files, agents: JSON.stringify(inv.agents ?? null) };
  };
  const plain = inventory({});
  for (const dir of [".agents", ".claude", ".kiro", ".cline"]) {
    assert.deepEqual(inventory(skill(`${dir}/skills/harness-bootstrap`)), plain, dir);
  }
  assert.deepEqual(inventory(skill(".agents/skills/harness-bootstrap"), false), inventory({}, false), "without git");
  assert.notDeepEqual(inventory(skill(".agents/skills/harness-bootstrap-extra")).files, plain.files);
  assert.notDeepEqual(inventory(skill("tools/skills/harness-bootstrap")).files, plain.files);
});

test("the scripts run from a path with spaces and through a link to the skill", { timeout: 60_000 }, () => {
  const spaced = path.join(tmpDir("hb-path-"), "my skills é", "harness-bootstrap");
  for (const dir of ["engine", "scripts"]) fs.cpSync(path.join(ROOT, dir), path.join(spaced, dir), { recursive: true });
  const linked = path.join(tmpDir("hb-link-"), "harness-bootstrap");
  fs.symlinkSync(ROOT, linked, "junction"); // "junction" needs no privilege on Windows; ignored elsewhere
  for (const dir of [spaced, linked]) {
    for (const script of ["detect", "scaffold"]) {
      const r = node([path.join(dir, "scripts", `${script}.mjs`), "--help"]);
      assert.match(r.out, /^usage: /, `${script} from ${dir}`);
    }
  }
});
