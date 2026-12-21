// Helpers for guard authors. Zero dependencies; all functions are pure.
import { matchAny } from "./glob.mjs";

const EXT_LANG = {
  js: "js", jsx: "js", mjs: "js", cjs: "js", ts: "js", tsx: "js", mts: "js", cts: "js", vue: "js", svelte: "js", astro: "js",
  go: "c", java: "c", kt: "c", kts: "c", scala: "c", groovy: "c", swift: "c", rs: "c", c: "c", h: "c", cc: "c", cpp: "c",
  hpp: "c", cs: "c", dart: "c", php: "c", css: "css", scss: "c", less: "c", proto: "c",
  py: "py", pyi: "py", rb: "hash", sh: "hash", bash: "hash", zsh: "hash", ps1: "hash", pl: "hash", r: "hash",
  yml: "hash", yaml: "hash", toml: "hash", tf: "tf", tfvars: "tf", hcl: "tf", ex: "hash", exs: "hash", nix: "hash",
  sql: "sql", html: "html", htm: "html", xml: "html", md: "html", mdx: "html", svg: "html",
  json: "none", txt: "none", env: "hash", ini: "hash", cfg: "hash", conf: "hash", properties: "hash",
};

/** Language family used for comment stripping: js | c | py | hash | tf | sql | html | css | none */
export function langOf(file) {
  const base = String(file).split("/").pop();
  if (/^(Dockerfile|Containerfile)(\..*)?$/i.test(base) || base.endsWith(".dockerfile")) return "hash";
  if (/^(Makefile|Jenkinsfile|Gemfile|Rakefile|Procfile|\.env.*|\.gitignore|\.dockerignore)$/.test(base)) return "hash";
  const ext = base.includes(".") ? base.split(".").pop().toLowerCase() : "";
  return EXT_LANG[ext] || "none";
}

/** Source language (finer than the comment family), for guards that care. */
export function sourceLang(file) {
  const ext = String(file).split(".").pop().toLowerCase();
  const map = {
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", tsx: "typescript",
    mts: "typescript", cts: "typescript", py: "python", go: "go", java: "java", kt: "kotlin", rb: "ruby", php: "php",
    rs: "rust", cs: "csharp", swift: "swift", dart: "dart", sql: "sql", sh: "shell", bash: "shell", zsh: "shell",
    // single-file components: their <script> blocks carry the imports and the logic
    vue: "typescript", svelte: "typescript", astro: "typescript",
  };
  return map[ext] || "other";
}

/**
 * Replace comments with spaces, preserving string literals, line numbers and column offsets.
 */
export function stripComments(text, lang) {
  const src = String(text);
  if (lang === "none") return src;
  const out = src.split("");
  const blank = (from, to) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== "\n" && out[k] !== "\r") out[k] = " ";
  };
  const lineComment = { js: ["//"], c: ["//"], py: ["#"], hash: ["#"], tf: ["#", "//"], sql: ["--"], css: [] }[lang] || [];
  const block = ["js", "c", "tf", "sql", "css"].includes(lang) ? ["/*", "*/"] : lang === "html" ? ["<!--", "-->"] : null;
  const quotes = lang === "html" || lang === "css" ? [] : lang === "js" ? ["'", '"', "`"] : lang === "py" ? ["'", '"'] : lang === "c" ? ["'", '"', "`"] : ["'", '"'];
  let i = 0;
  const n = src.length;
  while (i < n) {
    // python triple quotes
    if (lang === "py" && (src.startsWith('"""', i) || src.startsWith("'''", i))) {
      const q = src.slice(i, i + 3);
      const end = src.indexOf(q, i + 3);
      i = end === -1 ? n : end + 3;
      continue;
    }
    const ch = src[i];
    if (quotes.includes(ch)) {
      // hash-family: a lone apostrophe in prose/yaml values is common; only treat as string if closed on same line
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (src[j] === "\\" && ch !== "`") {
          j += 2;
          continue;
        }
        if (src[j] === ch) {
          closed = true;
          break;
        }
        if (src[j] === "\n" && ch !== "`") break;
        j++;
      }
      if (closed) {
        i = j + 1;
        continue;
      }
      i++;
      continue;
    }
    if (block && src.startsWith(block[0], i)) {
      const end = src.indexOf(block[1], i + block[0].length);
      const stop = end === -1 ? n : end + block[1].length;
      blank(i, stop);
      i = stop;
      continue;
    }
    const lc = lineComment.find((t) => src.startsWith(t, i));
    if (lc) {
      // `#` inside hash languages only starts a comment at line start or after whitespace (avoid URLs/anchors)
      if (lc === "#" && i > 0 && !/\s/.test(src[i - 1])) {
        i++;
        continue;
      }
      if (lc === "//" && i > 0 && src[i - 1] === ":") {
        i += 2;
        continue;
      }
      let end = src.indexOf("\n", i);
      if (end === -1) end = n;
      blank(i, end);
      i = end;
      continue;
    }
    i++;
  }
  return out.join("");
}

export function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

export function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** All matches of `re` in `text` with 1-based line numbers. */
export function findAll(text, re) {
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  const rx = new RegExp(re.source, flags);
  const starts = lineIndex(text);
  const res = [];
  let m;
  while ((m = rx.exec(text))) {
    res.push({ index: m.index, line: lineAt(starts, m.index), match: m[0], groups: m });
    if (m[0] === "") rx.lastIndex++;
  }
  return res;
}

/** Convenience: findings for every match of `re` (one per line). */
export function matchLines(text, re, message, extra = {}) {
  const seen = new Set();
  const out = [];
  for (const m of findAll(text, re)) {
    if (seen.has(m.line)) continue;
    seen.add(m.line);
    out.push({ line: m.line, message: typeof message === "function" ? message(m) : message, ...extra });
  }
  return out;
}

export const TEST_GLOBS = [
  "**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/test_*.py", "**/tests/**", "**/__tests__/**",
  "**/test/**", "**/spec/**", "**/testdata/**", "**/fixtures/**", "**/__mocks__/**", "**/e2e/**",
];

export function isTestFile(file) {
  return matchAny(file, TEST_GLOBS);
}

/** Bundled or minified output (very long lines). Hygiene guards skip it; security guards should not. */
export function looksMinified(content) {
  const s = String(content);
  if (s.length < 2000) return false;
  const lines = s.split("\n");
  return s.length / lines.length > 250 || lines.some((l) => l.length > 5000);
}

/** Shannon entropy (bits per char) — used to tell real secrets from placeholders. */
export function entropy(s) {
  const str = String(s);
  if (!str) return 0;
  const freq = new Map();
  for (const ch of str) freq.set(ch, (freq.get(ch) || 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / str.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const PLACEHOLDER = /^(?:x+|\*+|\.+|-+|<[^>]*>|\$\{[^}]*\}|\$\w+|%\w+%|\{\{[^}]*\}\}|your[-_ ].*|changeme|change[-_]me|replace[-_]?me|example.*|dummy.*|fake.*|test.*|sample.*|placeholder.*|redacted|secret|password|passw0rd|null|none|undefined|todo|tbd|foo|bar|baz)$/i;

export function isPlaceholder(value) {
  const v = String(value).trim();
  return !v || PLACEHOLDER.test(v) || /^(process\.env|os\.environ|env\(|getenv|System\.getenv|ENV\[)/.test(v);
}

/** Blank out string-literal contents on a line (keeps `${expr}` inside template literals). */
export function blankStrings(line) {
  let out = "";
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === "\\") {
        out += "  ";
        i++;
        continue;
      }
      if (q === "`" && ch === "$" && line[i + 1] === "{") {
        const end = line.indexOf("}", i);
        if (end !== -1) {
          out += line.slice(i, end + 1);
          i = end;
          continue;
        }
      }
      if (ch === q) {
        q = null;
        out += ch;
      } else out += " ";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") q = ch;
    out += ch;
  }
  return out;
}
