// Makes this repository's modules believe they run on Windows:
//   node --import ./tests/win32-sim.mjs tests/policy.test.mjs        (Node.js 22.15 or newer)
// They get path.win32, a C: drive kept in a temp directory, and process.platform "win32". Node's own
// modules are untouched. It covers path handling, not the operating system: the Windows CI job is
// still the real check.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import { registerHooks } from "node:module";

const { win32, posix } = path;
const drive = fs.realpathSync(fs.mkdtempSync(posix.join(os.tmpdir(), "hb-win32-")));
process.on("exit", () => fs.rmSync(drive, { recursive: true, force: true }));
for (const d of ["Temp", "Users/dev", "work"]) fs.mkdirSync(posix.join(drive, d), { recursive: true });

// the process has no drive: C:\work is the current directory of path.win32
const resolve = (...parts) => win32.resolve("C:\\work", ...parts);
const simPath = { ...win32, resolve, relative: (a, b) => win32.relative(resolve(a), resolve(b)) };

/** C:\a\b → <drive>/a/b */
const toReal = (p) => {
  if (typeof p !== "string") return p;
  const abs = resolve(p);
  return /^c:/i.test(abs) ? posix.join(drive, abs.slice(2).replace(/\\/g, "/")) : `/nonexistent-drive/${abs.replace(/[\\:]+/g, "/")}`;
};
const toWin = (p) => "C:\\" + p.slice(drive.length + 1).replace(/\//g, "\\");

const simFs = { ...fs };
for (const name of ["readFileSync", "writeFileSync", "readdirSync", "statSync", "lstatSync", "existsSync", "accessSync", "mkdirSync", "rmSync", "unlinkSync", "chmodSync"]) {
  simFs[name] = (p, ...rest) => fs[name](toReal(p), ...rest);
}
simFs.mkdtempSync = (p) => toWin(fs.mkdtempSync(toReal(p)));
simFs.symlinkSync = (target, p) => fs.symlinkSync(toReal(target), toReal(p));
simFs.realpathSync = (p) => toWin(fs.realpathSync.native(toReal(p)));
simFs.realpathSync.native = simFs.realpathSync;

const simOs = { ...os, homedir: () => process.env.USERPROFILE, tmpdir: () => "C:\\Temp", platform: () => "win32" };
const simCp = { ...cp, spawnSync: (cmd, args, opts = {}) => cp.spawnSync(cmd, args, { ...opts, cwd: opts.cwd && toReal(opts.cwd) }) };

globalThis.__win32sim = { path: simPath, fs: simFs, os: simOs, child_process: simCp };
process.env.USERPROFILE = "C:\\Users\\dev";
Object.defineProperty(process, "platform", { value: "win32" });

const repo = new URL("../", import.meta.url).href;
registerHooks({
  resolve(spec, context, next) {
    const name = /^node:(path|fs|os|child_process)$/.exec(spec)?.[1];
    if (!name || !context.parentURL?.startsWith(repo) || context.parentURL.endsWith("/win32-sim.mjs")) return next(spec, context);
    return { url: `win32sim:${name}`, format: "module", shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith("win32sim:")) return next(url, context);
    const name = url.slice("win32sim:".length);
    const named = name === "child_process" ? "export const { spawnSync, spawn, execFileSync } = m;" : "";
    return { format: "module", shortCircuit: true, source: `const m = globalThis.__win32sim.${name}; export default m; ${named}` };
  },
});
