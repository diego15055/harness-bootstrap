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

/**
 * A `[...]` class as regex source. JS rejects a reversed range (`[z-a]`, or the text of a Markdown
 * link), which shells and search tools read as empty or by locale order. A glob taken from a command
 * passes `unreadable` to choose the reading that protects: "any" character where a match widens what
 * is judged, "none" where it narrows it (an exclusion). Without it, the error stands: a glob written
 * in the policy is a mistake to fix.
 */
export function classSource(source, unreadable) {
  try {
    new RegExp(source);
    return source;
  } catch (err) {
    if (!unreadable) throw err;
    return unreadable === "any" ? "[^/]" : "(?!)";
  }
}

// POSIX classes as regex class members (ASCII)
const POSIX = {
  alnum: "A-Za-z0-9", alpha: "A-Za-z", ascii: "\\x00-\\x7f", blank: " \\t", cntrl: "\\x00-\\x1f\\x7f",
  digit: "0-9", graph: "!-~", lower: "a-z", print: " -~", punct: "!-\\/:-@\\[-`{-~", space: "\\s",
  upper: "A-Z", word: "A-Za-z0-9_", xdigit: "0-9A-Fa-f",
};
const member = (c) => c.replace(/[\\\]^]/g, "\\$&");

/**
 * The bracket expression opening at `s[i]`: `[…]` or `[!…]`, where a `]` that comes first is a
 * member, and `[:alpha:]`, `[=a=]` and `[.a.]` are read inside it. `open` and `close` are the
 * characters that stand for the brackets, `plain` gives a member as typed. Returns
 * {end, source, posix} with the regex source of the class, or null when it is never closed.
 */
export function bracketExpression(s, i, { open = "[", close = "]", plain = (t) => t } = {}) {
  let j = i + 1;
  const negate = s[j] === "!" || s[j] === "^";
  if (negate) j++;
  let body = "";
  let posix = false;
  let unknown = false;
  for (const first = j; j < s.length; j++) {
    if (s[j] === close && j > first) {
      return { end: j, posix, source: unknown ? "[^/]" : `[${negate ? "^" : ""}${body}]` };
    }
    const kind = s[j + 1];
    const stop = s[j] === open && [":", "=", "."].includes(kind) ? s.indexOf(kind + close, j + 2) : -1;
    if (stop === -1) {
      body += s[j] === "-" ? "-" : member(plain(s[j]));
      continue;
    }
    const name = plain(s.slice(j + 2, stop));
    posix = true;
    if (kind === ":" && Object.hasOwn(POSIX, name)) body += POSIX[name];
    else if (kind !== ":" && name.length === 1) body += member(name);
    else unknown = true; // a name this does not know: any character
    j = stop + 1;
  }
  return null;
}

function compileOne(glob, unreadable) {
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
      const cls = bracketExpression(g, i);
      if (!cls) {
        re += "\\[";
        continue;
      }
      // ripgrep reads no POSIX class, so one must not narrow what is judged
      re += cls.posix && unreadable === "none" ? "(?!)" : classSource(cls.source, unreadable);
      i = cls.end;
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

export function globToRegExps(glob, unreadable = "") {
  const key = `${unreadable}:${glob}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = expandBraces(glob).map((g) => compileOne(g, unreadable));
    cache.set(key, hit);
  }
  return hit;
}

export function matchGlob(path, glob, unreadable) {
  const p = normalizePath(path);
  return globToRegExps(glob, unreadable).some((re) => re.test(p));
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
