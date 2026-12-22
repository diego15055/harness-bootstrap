// Shared test helpers: temp dirs, running the CLIs, minimal contexts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG } from "../engine/lib/config.mjs";
import { deepMerge } from "../engine/lib/util.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function tmpDir(prefix = "hb-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function write(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content, null, 2));
  }
}

export function run(cmd, args, { cwd, input, env } = {}) {
  const r = spawnSync(cmd, args, { cwd, input, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...(env || {}) }, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, stdout: r.stdout || "", stderr: r.stderr || "", out: `${r.stdout || ""}${r.stderr || ""}` };
}

export const node = (args, opts) => run(process.execPath, args, opts);
export const harness = (root, args, opts = {}) => node([path.join(root, "harness/bin/harness.mjs"), ...args], { cwd: root, ...opts });
export const scaffold = (args, opts) => node([path.join(ROOT, "scripts/scaffold.mjs"), ...args], opts);
export const detectCli = (args, opts) => node([path.join(ROOT, "scripts/detect.mjs"), ...args], opts);

export function gitInit(root) {
  run("git", ["init", "-q"], { cwd: root });
  run("git", ["config", "user.email", "test@example.invalid"], { cwd: root });
  run("git", ["config", "user.name", "test"], { cwd: root });
}

/** An in-memory context for unit tests of engine modules. */
export function memCtx(config = {}, root = "/repo") {
  const merged = deepMerge(DEFAULT_CONFIG, config);
  merged.policy = { paths: "/nonexistent/paths.json", commands: "/nonexistent/commands.json" };
  return { root, harnessDir: path.join(root, "harness"), harnessRel: "harness", config: merged, configErrors: [] };
}
