// Import extraction and resolution for architecture guards (boundaries, layers).
// Heuristic and dependency-free: covers JS/TS, Python, Go, Java/Kotlin, C#, Rust, PHP, Ruby.
import path from "node:path";
import { normalizePath } from "./glob.mjs";
import { findAll, stripComments, langOf, sourceLang } from "./scan.mjs";
import { componentFor } from "./config.mjs";

const PATTERNS = {
  javascript: [
    /\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s+)?from\s+["']([^"']+)["']/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  ],
  python: [/^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import\b/gm, /^[ \t]*import[ \t]+([\w.]+(?:[ \t]*,[ \t]*[\w.]+)*)/gm],
  go: [/^\s*import\s+(?:\w+\s+)?"([^"]+)"/gm, /^\s*(?:[\w.]+\s+)?"([^"]+)"\s*$/gm],
  java: [/^\s*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?\s*;?/gm],
  kotlin: [/^\s*import\s+([\w.]+)/gm],
  csharp: [/^\s*using\s+(?:static\s+)?([\w.]+)\s*;/gm],
  rust: [/^\s*(?:pub\s+)?use\s+([\w:]+)/gm, /^\s*extern\s+crate\s+(\w+)/gm],
  php: [/^\s*use\s+([\w\\]+)/gm, /\b(?:require|include)(?:_once)?\s*\(?\s*["']([^"']+)["']/g],
  ruby: [/\brequire(?:_relative)?\s*\(?\s*["']([^"']+)["']/g],
};
PATTERNS.typescript = PATTERNS.javascript;

/** Extract import specifiers with line numbers. */
export function extractImports(file, content) {
  const lang = sourceLang(file);
  const pats = PATTERNS[lang];
  if (!pats) return [];
  const clean = stripComments(content, langOf(file));
  const res = [];
  for (const re of pats) {
    for (const m of findAll(clean, re)) {
      const spec = m.groups[1];
      if (!spec) continue;
      if (lang === "python" && /^\s*import/.test(m.match)) {
        for (const part of spec.split(",")) res.push({ spec: part.trim(), line: m.line, lang });
      } else if (lang === "go" && re === PATTERNS.go[1]) {
        // only lines inside an import ( ... ) block
        if (insideGoImportBlock(clean, m.index)) res.push({ spec, line: m.line, lang });
      } else res.push({ spec, line: m.line, lang, relative: lang === "ruby" && m.match.includes("require_relative") });
    }
  }
  return res;
}

function insideGoImportBlock(text, index) {
  const before = text.slice(0, index);
  const open = before.lastIndexOf("import (");
  if (open === -1) return false;
  return before.indexOf(")", open) === -1;
}

const JS_EXT = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte", "/index.ts", "/index.tsx", "/index.js", "/index.mjs"];

/**
 * Resolve an import to { kind: "path", path } (repo-relative candidate path) or
 * { kind: "package", name } (bare specifier) or null.
 */
export function resolveImport(fromFile, imp, ctx) {
  const { spec, lang } = imp;
  const fromDir = path.posix.dirname(normalizePath(fromFile));
  if (lang === "javascript" || lang === "typescript") {
    if (spec.startsWith(".")) return { kind: "path", path: normalizePath(path.posix.join(fromDir, spec)) };
    const comp = componentFor(fromFile, ctx.config);
    for (const [prefix, target] of Object.entries(comp?.importAliases || ctx.config.importAliases || {})) {
      if (spec === prefix || spec.startsWith(prefix.endsWith("/") ? prefix : prefix + "/")) {
        const restPath = spec.slice(prefix.length).replace(/^\//, "");
        return { kind: "path", path: normalizePath(path.posix.join(target, restPath)) };
      }
    }
    return { kind: "package", name: spec };
  }
  if (lang === "python") {
    if (spec.startsWith(".")) {
      const dots = spec.match(/^\.+/)[0].length;
      let base = fromDir;
      for (let i = 1; i < dots; i++) base = path.posix.dirname(base);
      const restPath = spec.slice(dots).replace(/\./g, "/");
      return { kind: "path", path: normalizePath(restPath ? `${base}/${restPath}` : base) };
    }
    return { kind: "package", name: spec };
  }
  if (lang === "ruby" && imp.relative) return { kind: "path", path: normalizePath(path.posix.join(fromDir, spec)) };
  if (lang === "php" && /^\.\.?\//.test(spec)) return { kind: "path", path: normalizePath(path.posix.join(fromDir, spec)) };
  if (lang === "rust") return { kind: "package", name: spec.replace(/::.*/, "").replace(/_/g, "-") };
  if (lang === "php") return { kind: "package", name: spec.replace(/\\/g, ".") };
  return { kind: "package", name: spec };
}

/** Find the component a resolved import points into, if any. */
export function targetComponent(resolved, ctx) {
  if (!resolved) return null;
  if (resolved.kind === "path") {
    const p = resolved.path;
    for (const ext of JS_EXT) {
      const comp = componentFor(p + ext, ctx.config);
      if (comp) return comp;
    }
    return null;
  }
  const name = resolved.name;
  let best = null;
  let bestLen = -1;
  for (const comp of ctx.config.components || []) {
    for (const pkg of comp.packageNames || []) {
      const p = String(pkg);
      const hit = name === p || name.startsWith(p + "/") || name.startsWith(p + ".") || name.startsWith(p + "::");
      if (hit && p.length > bestLen) {
        best = comp;
        bestLen = p.length;
      }
    }
  }
  return best;
}

/** Map a resolved import to a repo-relative path inside `comp` when possible (for layer checks). */
export function pathWithinComponent(resolved, comp) {
  if (!resolved) return null;
  const base = normalizePath(comp.path || ".").replace(/\/+$/, "");
  const prefix = base === "" || base === "." ? "" : base + "/";
  if (resolved.kind === "path") return resolved.path.startsWith(prefix) || prefix === "" ? resolved.path : null;
  for (const pkg of comp.packageNames || []) {
    const p = String(pkg);
    for (const sep of ["/", ".", "::"]) {
      if (resolved.name === p) return prefix.replace(/\/$/, "") || ".";
      if (resolved.name.startsWith(p + sep)) {
        const tail = resolved.name.slice(p.length + sep.length).split(sep).join("/");
        return prefix + (comp.moduleRoot ? `${comp.moduleRoot}/` : "") + tail;
      }
    }
  }
  for (const root of comp.moduleRoots || []) {
    if (resolved.name === root || resolved.name.startsWith(root + ".")) return prefix + resolved.name.split(".").join("/");
  }
  return null;
}
