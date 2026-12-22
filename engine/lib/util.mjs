import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { normalizePath } from "./glob.mjs";

/** Directory that contains bin/ and lib/ (the `harness/` folder in a project). */
export const HARNESS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_IGNORED_DIRS = new Set([
  ".git", "node_modules", "bower_components", "jspm_packages", ".pnpm-store", ".yarn",
  "dist", "build", "out", "target", ".next", ".nuxt", ".svelte-kit", ".turbo", ".vercel",
  ".output", "coverage", ".nyc_output", ".cache", ".parcel-cache",
  ".venv", "venv", "env", "__pycache__", ".tox", ".mypy_cache", ".pytest_cache", ".ruff_cache",
  ".terraform", ".terragrunt-cache", "vendor", "Pods", "DerivedData", ".gradle", ".idea",
  "obj", ".dart_tool", ".pub-cache", "elm-stuff", "_build", "deps", ".stack-work", ".serverless",
]);

export function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function readJson(file, fallback = undefined) {
  const text = readText(file);
  if (text == null) return fallback;
  try {
    return JSON.parse(text);
  } catch (err) {
    const e = new Error(`Invalid JSON in ${file}: ${err.message}`);
    e.code = "EJSON";
    throw e;
  }
}

export function writeFileSafe(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

export function writeJson(file, value) {
  writeFileSafe(file, JSON.stringify(value, null, 2) + "\n");
}

export function exists(file) {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
}

export function isDir(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

/** Is the module at `metaUrl` the script node was started with? Holds through symlinks and any path. */
export function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

export function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

export function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

export function rel(root, file) {
  return normalizePath(path.relative(root, path.resolve(root, file)));
}

export function isBinary(buffer) {
  const n = Math.min(buffer.length, 8000);
  for (let i = 0; i < n; i++) if (buffer[i] === 0) return true;
  return false;
}

export function deepMerge(base, extra) {
  if (Array.isArray(base) || Array.isArray(extra)) return extra === undefined ? base : extra;
  if (typeof base !== "object" || base === null) return extra === undefined ? base : extra;
  if (typeof extra !== "object" || extra === null) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

export function slugify(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "untitled";
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- git

export function git(root, args, { input, allowFail = true } = {}) {
  const res = spawnSync("git", args, { cwd: root, encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
  if (res.error || res.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr || res.error}`);
  }
  return res.stdout;
}

export function isGitRepo(root) {
  return git(root, ["rev-parse", "--is-inside-work-tree"])?.trim() === "true";
}

export function gitTopLevel(root) {
  return git(root, ["rev-parse", "--show-toplevel"])?.trim() || null;
}

function splitZ(out) {
  return (out || "").split("\0").filter(Boolean).map(normalizePath);
}

/**
 * The harness-bootstrap skill itself, copied (or linked) into an agent's skills folder of the project.
 * It is a tool, not project code: detection and guards skip it. Other skills there are not skipped.
 * Not applied in listFiles(): the command policy must keep seeing every file.
 */
const BOOTSTRAP_SKILL = /^\.(agents|claude|cline|cursor|gemini|github|kiro)\/skills\/harness-bootstrap(\/|$)/;

export function isBootstrapSkill(file) {
  return BOOTSTRAP_SKILL.test(file);
}

/** All files of the project: tracked + untracked-not-ignored when in git, else a bounded walk. */
export function listFiles(root, { maxFiles = 200000 } = {}) {
  if (isGitRepo(root)) {
    const out = git(root, ["ls-files", "-co", "--exclude-standard", "-z"]);
    if (out != null) {
      const seen = new Set();
      const files = [];
      for (const f of splitZ(out)) {
        if (seen.has(f)) continue;
        seen.add(f);
        if (f.split("/").some((seg) => seg === "node_modules")) continue;
        if (exists(path.join(root, f))) files.push(f);
      }
      return files.slice(0, maxFiles);
    }
  }
  return walk(root, maxFiles);
}

export function walk(root, maxFiles = 200000) {
  const files = [];
  const stack = [""];
  while (stack.length && files.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const relPath = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!DEFAULT_IGNORED_DIRS.has(e.name)) stack.push(relPath);
      } else if (e.isFile()) {
        files.push(relPath);
        if (files.length >= maxFiles) break;
      }
    }
  }
  return files.sort();
}

export function stagedFiles(root) {
  return splitZ(git(root, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]));
}

/** Files changed relative to `base` (merge-base) plus uncommitted and untracked changes. */
export function changedFiles(root, base) {
  const set = new Set();
  if (base) {
    const mb = git(root, ["merge-base", base, "HEAD"])?.trim();
    for (const f of splitZ(git(root, ["diff", "--name-only", "--diff-filter=ACMR", "-z", `${mb || base}...HEAD`]))) set.add(f);
  }
  for (const f of splitZ(git(root, ["diff", "--name-only", "--diff-filter=ACMR", "-z", "HEAD"]))) set.add(f);
  for (const f of splitZ(git(root, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]))) set.add(f);
  for (const f of splitZ(git(root, ["ls-files", "-o", "--exclude-standard", "-z"]))) set.add(f);
  return [...set].filter((f) => exists(path.join(root, f))).sort();
}

/** Name-status of changes between base and HEAD: [{status, file, from?}] */
export function diffNameStatus(root, base) {
  const mb = git(root, ["merge-base", base, "HEAD"])?.trim();
  const out = git(root, ["diff", "--name-status", "-z", "-M", `${mb || base}...HEAD`]);
  if (out == null) return null;
  const parts = out.split("\0").filter((x) => x !== "");
  const res = [];
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    if (status.startsWith("R") || status.startsWith("C")) {
      res.push({ status: status[0], from: normalizePath(parts[i++]), file: normalizePath(parts[i++]) });
    } else {
      res.push({ status: status[0], file: normalizePath(parts[i++]) });
    }
  }
  return res;
}

export function stagedContent(root, file) {
  return git(root, ["show", `:${file}`]);
}

export function treeFingerprint(root) {
  if (!isGitRepo(root)) return null;
  const status = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]) || "";
  const diff = git(root, ["diff", "HEAD", "--no-ext-diff"]) || "";
  const head = git(root, ["rev-parse", "HEAD"])?.trim() || "";
  const untracked = splitZ(git(root, ["ls-files", "-o", "--exclude-standard", "-z"]))
    .map((f) => {
      try {
        const st = fs.statSync(path.join(root, f));
        return `${f}:${st.size}:${st.mtimeMs}`;
      } catch {
        return f;
      }
    })
    .join("\n");
  return sha256([head, status, diff, untracked].join("\0")).slice(0, 24);
}

// ---------------------------------------------------------------- output

const useColor = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const c = {
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  blue: paint(34),
  dim: paint(2),
  bold: paint(1),
};

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("-") && VALUE_FLAGS.has(a.slice(2))) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = true;
    } else if (a.startsWith("-") && a.length > 1) {
      for (const ch of a.slice(1)) flags[SHORT[ch] || ch] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

const VALUE_FLAGS = new Set([
  "format", "base", "component", "agent", "cmd", "root", "file", "title", "level", "scope", "out", "limit", "id", "plan",
  "role", "why", "applies", "when", "yields", "audit", "by", "accept",
  "notes", "reason", "steps", "sizes",
]);
const SHORT = { h: "help", q: "quiet", v: "verbose" };
