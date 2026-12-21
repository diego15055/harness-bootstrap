// Session continuity: progress log, execution plans, last verify result, git summary.
import fs from "node:fs";
import path from "node:path";
import { readText, readJson, writeJson, isDir, git, isGitRepo, estimateTokens } from "./util.mjs";

export function cacheDir(ctx) {
  return path.join(ctx.harnessDir, "state", ".cache");
}

export function lastVerifyPath(ctx) {
  return path.join(cacheDir(ctx), "last-verify.json");
}

export function readLastVerify(ctx) {
  try {
    return readJson(lastVerifyPath(ctx), null);
  } catch {
    return null;
  }
}

export function writeLastVerify(ctx, data) {
  writeJson(lastVerifyPath(ctx), data);
}

/** Last entry of PROGRESS.md (entries start with `## `). */
export function lastProgress(ctx, maxChars = 900) {
  const text = readText(path.resolve(ctx.root, ctx.config.state?.progress || "docs/PROGRESS.md"));
  if (!text) return null;
  const parts = text.split(/^(?=## )/m).filter((p) => p.startsWith("## "));
  if (!parts.length) return null;
  const last = parts[parts.length - 1].trim();
  return last.length > maxChars ? last.slice(0, maxChars) + " …" : last;
}

/** Active execution plans with checkbox progress and the next unchecked step. */
export function activePlans(ctx) {
  const dir = path.resolve(ctx.root, ctx.config.state?.plans || "docs/plans", "active");
  if (!isDir(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const text = readText(path.join(dir, f)) || "";
      const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || f;
      const boxes = [...text.matchAll(/^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/gm)];
      const done = boxes.filter((b) => b[1].toLowerCase() === "x").length;
      const next = boxes.find((b) => b[1] === " ");
      return { file: path.posix.join(ctx.config.state?.plans || "docs/plans", "active", f), title, total: boxes.length, done, next: next ? next[2].trim() : null };
    });
}

export function gitSummary(root) {
  if (!isGitRepo(root)) return null;
  const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim() || "?";
  const status = git(root, ["status", "--porcelain=v1"]) || "";
  const dirty = status.split("\n").filter(Boolean);
  const last = git(root, ["log", "-1", "--format=%h %s (%cr)"])?.trim() || "";
  return { branch, dirty: dirty.length, dirtyFiles: dirty.slice(0, 8).map((l) => l.slice(3)), last };
}

function ago(iso) {
  if (!iso) return "never";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Compact session briefing (target: ≤ 400 tokens). */
export function renderStatus(ctx) {
  const { config } = ctx;
  const lines = [];
  lines.push(`# Harness status — ${config.project.name} (${config.project.tier})`);
  if (config.project.summary) lines.push(config.project.summary);
  const langs = config.project.languages || {};
  lines.push(`Languages: code=${langs.code || "en"} · docs=${langs.docs || "en"} · conversation=${langs.conversation || "en"}`);
  const plans = activePlans(ctx);
  if (plans.length) {
    lines.push("", "## Active plan" + (plans.length > 1 ? `s (${plans.length} — keep one active)` : ""));
    for (const p of plans.slice(0, 3)) {
      lines.push(`- ${p.title} — ${p.done}/${p.total} steps · ${p.file}`);
      if (p.next) lines.push(`  next: ${p.next}`);
    }
  } else lines.push("", "## Active plan", "- none — for multi-step work create one: `node harness/bin/harness.mjs new plan \"<title>\"`");
  const prog = lastProgress(ctx, 600);
  if (prog) lines.push("", "## Last progress entry", prog);
  const lv = readLastVerify(ctx);
  lines.push("", "## Last verify");
  if (lv) {
    const failed = (lv.steps || []).filter((s) => !s.ok && !s.skipped).map((s) => (s.component ? `${s.name}:${s.component}` : s.name));
    lines.push(`- ${lv.ok ? "PASS" : "FAIL"} ${ago(lv.at)}${failed.length ? ` — failing: ${failed.join(", ")}` : ""}`);
  } else lines.push("- never run in this checkout");
  const g = gitSummary(ctx.root);
  if (g) {
    lines.push("", "## Git", `- branch ${g.branch} · ${g.dirty} changed file(s) · last commit: ${g.last}`);
    if (g.dirtyFiles.length) lines.push(`- changed: ${g.dirtyFiles.join(", ")}${g.dirty > g.dirtyFiles.length ? " …" : ""}`);
  }
  lines.push(
    "",
    "## Loop",
    "1. `rules-for <path>` before editing · 2. implement the active plan step only · 3. `verify` before claiming done · 4. append to PROGRESS.md before ending.",
  );
  const text = lines.join("\n") + "\n";
  return { text, tokens: estimateTokens(text) };
}

// Per-session memory used by hooks (which rules were already injected).
export function sessionState(ctx, sessionId) {
  const file = path.join(cacheDir(ctx), "sessions", `${String(sessionId || "default").replace(/[^\w.-]/g, "_")}.json`);
  let data = { injected: [] };
  try {
    data = readJson(file, data) || data;
  } catch {
    /* corrupted cache: start fresh */
  }
  return {
    data,
    save() {
      writeJson(file, data);
    },
  };
}

export function pruneSessions(ctx, maxAgeDays = 7) {
  const dir = path.join(cacheDir(ctx), "sessions");
  if (!isDir(dir)) return;
  const cutoff = Date.now() - maxAgeDays * 86400000;
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    try {
      if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
    } catch {
      /* ignore */
    }
  }
}
