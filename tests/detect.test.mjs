import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpDir, write, run, gitInit, detectCli } from "./helpers.mjs";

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
