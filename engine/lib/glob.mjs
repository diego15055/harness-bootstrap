// Minimal, dependency-free glob matcher.
// Supported: `**` (any number of segments), `*`, `?`, `[abc]`, `[!abc]`, `{a,b}` (nestable),
// leading `!` for negation in pattern lists. Patterns match the full repo-relative POSIX path.
// Dotfiles are matched by `*` and `**` (this is not a shell).

const cache = new Map();

export function normalizePath(p) {
  let s = String(p).replace(/\\/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  return s.replace(/\/{2,}/g, "/");
}

export function expandBraces(pattern) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/s.exec(pattern);
  if (!m) return [pattern];
  const [, pre, body, post] = m;
  if (!body.includes(",")) return expandBraces(`${pre}\u0000${body}\u0001${post}`).map(restoreLiteralBraces);
  return [...new Set(body.split(",").flatMap((opt) => expandBraces(pre + opt + post)))];
}

function restoreLiteralBraces(s) {
  return s.replace(/\u0000/g, "{").replace(/\u0001/g, "}");
}

function compileOne(glob) {
  const g = normalizePath(glob);
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        const atSegmentStart = i === 0 || g[i - 1] === "/";
        const j = i + 2;
        if (atSegmentStart && (g[j] === "/" || j === g.length)) {
          if (g[j] === "/") {
            re += "(?:.*/)?";
            i = j;
          } else {
            re += ".*";
            i = j - 1;
          }
          continue;
        }
        re += "[^/]*";
        i++;
        continue;
      }
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else if (c === "[") {
      const end = g.indexOf("]", i + 2);
      if (end === -1) {
        re += "\\[";
        continue;
      }
      let cls = g.slice(i + 1, end);
      if (cls.startsWith("!")) cls = "^" + cls.slice(1);
      re += "[" + cls.replace(/\\/g, "\\\\") + "]";
      i = end;
    } else if (c === "\u0000") {
      re += "\\{";
    } else if (c === "\u0001") {
      re += "\\}";
    } else {
      re += c.replace(/[.+^${}()|\\/]/g, "\\$&");
    }
  }
  return new RegExp("^" + re + "$");
}

export function globToRegExps(glob) {
  let hit = cache.get(glob);
  if (!hit) {
    hit = expandBraces(glob).map(compileOne);
    cache.set(glob, hit);
  }
  return hit;
}

export function matchGlob(path, glob) {
  const p = normalizePath(path);
  return globToRegExps(glob).some((re) => re.test(p));
}

/** gitignore-like evaluation: later patterns win; `!pattern` re-excludes. */
export function matchAny(path, patterns) {
  if (!patterns || patterns.length === 0) return false;
  let result = false;
  for (const raw of patterns) {
    if (!raw) continue;
    const negated = raw.startsWith("!");
    const glob = negated ? raw.slice(1) : raw;
    if (matchGlob(path, glob)) result = !negated;
  }
  return result;
}

/** Literal directory prefix of a glob (`services/api/src/**` → `services/api/src`). */
export function globBase(glob) {
  const parts = normalizePath(glob).split("/");
  const out = [];
  for (const part of parts) {
    if (/[*?[{]/.test(part)) break;
    out.push(part);
  }
  return out.join("/");
}
