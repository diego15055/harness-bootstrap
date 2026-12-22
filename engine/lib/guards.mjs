import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { matchAny, normalizePath } from "./glob.mjs";
import { isBinary, readJson, writeJson, sha256, exists, isDir, git, diffNameStatus, isBootstrapSkill } from "./util.mjs";
import { langOf } from "./scan.mjs";
import { componentFor } from "./config.mjs";
import { isAdoptedSkillFile } from "./skillset.mjs";

export const DEFAULT_EXCLUDES = [
  "**/node_modules/**", "**/vendor/**", "**/dist/**", "**/build/**", "**/.next/**", "**/coverage/**",
  "**/*.min.js", "**/*.min.css", "**/*.map", "**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock",
  "**/bun.lock*", "**/poetry.lock", "**/uv.lock", "**/Cargo.lock", "**/go.sum", "**/composer.lock", "**/Gemfile.lock",
];

const GUARD_FIELDS = ["id", "severity"];

/** Load guards from harness/guards/core/*.mjs and harness/guards/*.mjs */
export async function loadGuards(ctx) {
  const dirs = [
    { dir: path.join(ctx.harnessDir, "guards", "core"), core: true },
    { dir: path.join(ctx.harnessDir, "guards"), core: false },
  ];
  const guards = new Map();
  const errors = [];
  for (const { dir, core } of dirs) {
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith(".mjs") || name.startsWith("_")) continue;
      const file = path.join(dir, name);
      try {
        const mod = await import(pathToFileURL(file).href);
        const g = mod.default;
        const missing = GUARD_FIELDS.filter((f) => !g || !g[f]);
        if (missing.length) throw new Error(`missing ${missing.join(", ")}`);
        if (typeof g.scan !== "function" && typeof g.scanProject !== "function") throw new Error("needs scan() or scanProject()");
        if (!["error", "warning"].includes(g.severity)) throw new Error(`severity must be error|warning`);
        if (guards.has(g.id)) throw new Error(`duplicate guard id "${g.id}"`);
        guards.set(g.id, { ...g, core, source: normalizePath(path.relative(ctx.root, file)) });
      } catch (err) {
        errors.push({ file: normalizePath(path.relative(ctx.root, file)), message: `guard failed to load: ${err.message}` });
      }
    }
  }
  return { guards, errors };
}

export function enabledGuards(guards, config, only) {
  const enabled = config.guards?.enabled;
  const disabled = new Set(config.guards?.disabled || []);
  return [...guards.values()].filter((g) => {
    if (only && only.length) return only.includes(g.id);
    if (disabled.has(g.id)) return false;
    if (Array.isArray(enabled)) return enabled.includes(g.id);
    return g.defaultEnabled !== false;
  });
}

/**
 * Run guards over files.
 * @param files repo-relative paths to scan with file-level guards
 * @param opts.read (rel) => string|null  content provider (defaults to working tree)
 * @param opts.project boolean  also run repository-level guards
 * @param opts.base  git ref for guards that compare with a base (e.g. migration-immutable)
 */
export function runGuards(ctx, guardList, files, opts = {}) {
  // third-party text is not code this project writes: adopted skills are pinned by hash instead
  const ours = (f) => !isBootstrapSkill(f) && !isAdoptedSkillFile(ctx, f);
  files = files.filter(ours);
  const allFiles = opts.allFiles ? opts.allFiles.filter(ours) : files;
  const read = opts.read || ((rel) => readWorkingFile(ctx, rel));
  // The engine itself is tested upstream; its sources and fixtures intentionally contain the patterns guards look for.
  const h = ctx.harnessRel === "." ? "" : `${ctx.harnessRel}/`;
  const globalExclude = [...DEFAULT_EXCLUDES, ...(ctx.config.guards?.exclude || []), `${h}evals/**`, `${h}guards/**`, `${h}lib/**`, `${h}bin/**`];
  const maxBytes = ctx.config.guards?.maxFileBytes || 1_000_000;
  const cache = new Map();
  const getContent = (rel) => {
    if (cache.has(rel)) return cache.get(rel);
    const v = read(rel, maxBytes);
    cache.set(rel, v);
    return v;
  };
  const findings = [];
  const crashes = [];
  const suppressed = [];
  for (const g of guardList) {
    const options = { ...(g.options || {}), ...(ctx.config.guards?.options?.[g.id] || {}) };
    const exclude = [...globalExclude, ...(g.exclude || [])];
    if (typeof g.scan === "function") {
      for (const file of files) {
        if (g.include && !matchAny(file, g.include)) continue;
        if (matchAny(file, exclude)) continue;
        const content = getContent(file);
        if (content == null) continue;
        let res;
        try {
          res = g.scan({ file, content, lines: content.split(/\r?\n/), lang: langOf(file), options, config: ctx.config, component: componentFor(file, ctx.config), ctx });
        } catch (err) {
          crashes.push({ guard: g.id, file, message: err.message });
          continue;
        }
        const lines = content.split(/\r?\n/);
        for (const f of res || []) {
          const sup = suppression(lines, f.line, g.id);
          if (sup === "ok") {
            suppressed.push({ guard: g.id, file, line: f.line });
            continue;
          }
          const fin = toFinding(g, { ...f, file: f.file || file }, content);
          if (sup === "no-reason") fin.message += " (harness-ignore found but it needs a reason: `harness-ignore " + g.id + ": <why>`)";
          findings.push(fin);
        }
      }
    }
    if (opts.project && typeof g.scanProject === "function") {
      let res;
      try {
        res = g.scanProject({ files: allFiles, root: ctx.root, config: ctx.config, options, ctx, base: opts.base, git: (args) => git(ctx.root, args), diffNameStatus: (b) => diffNameStatus(ctx.root, b), read: getContent });
      } catch (err) {
        crashes.push({ guard: g.id, file: "(project)", message: err.message });
        continue;
      }
      for (const f of res || []) findings.push(toFinding(g, f, f.file ? getContent(f.file) : null));
    }
  }
  findings.sort((a, b) => sevRank(a.severity) - sevRank(b.severity) || a.file.localeCompare(b.file) || a.line - b.line);
  return { findings, crashes, suppressed };
}

/**
 * Inline suppression on the finding line or the line above:
 *   // harness-ignore sql-injection: identifiers come from a fixed allowlist
 * Returns "ok" | "no-reason" | null.
 */
export function suppression(lines, line, guardId) {
  if (!line) return null;
  for (const l of [lines[line - 1], lines[line - 2]]) {
    if (!l || !l.includes("harness-ignore")) continue;
    const m = /harness-ignore\s+([\w-]+(?:\s*,\s*[\w-]+)*)\s*(?::\s*(\S.*))?/.exec(l);
    if (!m) continue;
    const ids = m[1].split(",").map((s) => s.trim());
    if (!ids.includes(guardId)) continue;
    return m[2] && m[2].replace(/\*\/|-->|#}/g, "").trim().length >= 3 ? "ok" : "no-reason";
  }
  return null;
}

function sevRank(s) {
  return s === "error" ? 0 : 1;
}

function toFinding(g, f, content) {
  const line = Math.max(0, f.line || 0);
  const text = content && line ? (content.split(/\r?\n/)[line - 1] || "") : "";
  const finding = {
    guard: g.id,
    severity: f.severity || g.severity,
    file: normalizePath(f.file || ""),
    line,
    message: f.message || g.title || g.id,
    fix: f.fix || g.fix || "",
    rules: g.rules || [],
    snippet: g.redact ? "" : text.trim().slice(0, 200),
  };
  finding.fingerprint = sha256([finding.guard, finding.file, normalizeSnippet(text) || finding.message].join("\0")).slice(0, 20);
  return finding;
}

function normalizeSnippet(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

export function readWorkingFile(ctx, rel, maxBytes = 1_000_000) {
  const abs = path.join(ctx.root, rel);
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size > maxBytes) return null;
    const buf = fs.readFileSync(abs);
    if (isBinary(buf)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- baseline (ratchet)

export function baselinePath(ctx) {
  return path.join(ctx.harnessDir, "baseline.json");
}

export function loadBaseline(ctx) {
  const file = baselinePath(ctx);
  if (!exists(file)) return { version: 1, entries: {} };
  const data = readJson(file, { version: 1, entries: {} });
  data.entries ||= {};
  return data;
}

export function baselineTotal(b) {
  return Object.values(b?.entries || {}).reduce((s, e) => s + (e.count || 0), 0);
}

/** Mark findings as new or baselined. `scopeFiles` limits stale detection to scanned files. */
export function classify(findings, baseline, scopeFiles) {
  const budget = new Map(Object.entries(baseline.entries || {}).map(([fp, e]) => [fp, e.count || 0]));
  for (const f of findings) {
    const left = budget.get(f.fingerprint) || 0;
    if (left > 0) {
      f.status = "baselined";
      budget.set(f.fingerprint, left - 1);
    } else f.status = "new";
  }
  const scope = scopeFiles ? new Set(scopeFiles) : null;
  const fixed = [];
  for (const [fp, left] of budget) {
    if (left <= 0) continue;
    const e = baseline.entries[fp];
    if (!scope || scope.has(e.file) || e.file === "") fixed.push({ fingerprint: fp, ...e, remaining: left });
  }
  return { findings, fixed };
}

/** Compute a new baseline from findings. Refuses growth unless allowGrowth. */
export function nextBaseline(findings, prev, { allowGrowth = false } = {}) {
  const entries = {};
  for (const f of findings) {
    const e = (entries[f.fingerprint] ||= { guard: f.guard, file: f.file, message: f.message, count: 0 });
    e.count++;
  }
  const growth = [];
  for (const [fp, e] of Object.entries(entries)) {
    const before = prev.entries?.[fp]?.count || 0;
    if (e.count > before) growth.push({ ...e, added: e.count - before });
  }
  if (growth.length && !allowGrowth && Object.keys(prev.entries || {}).length > 0) {
    return { ok: false, growth };
  }
  return {
    ok: true,
    growth,
    baseline: { version: 1, generatedAt: new Date().toISOString(), total: findings.length, entries: sortObj(entries) },
  };
}

function sortObj(o) {
  return Object.fromEntries(Object.entries(o).sort(([, a], [, b]) => a.file.localeCompare(b.file) || a.guard.localeCompare(b.guard)));
}

export function saveBaseline(ctx, data) {
  writeJson(baselinePath(ctx), data);
}

/** Baseline growth relative to a git ref (used in CI). */
export function baselineGrowthSince(ctx, ref) {
  const relFile = normalizePath(path.relative(ctx.root, baselinePath(ctx)));
  const old = git(ctx.root, ["show", `${ref}:${relFile}`]);
  if (old == null) return null;
  let prev;
  try {
    prev = JSON.parse(old);
  } catch {
    return null;
  }
  const cur = loadBaseline(ctx);
  return { before: baselineTotal(prev), after: baselineTotal(cur) };
}
