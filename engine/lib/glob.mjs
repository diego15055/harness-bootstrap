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
// A class with a known shape: plain members (no bracket, backslash or slash) and POSIX names.
const CLASS = new RegExp(`^\\[(?![!^]\\])([!^]?)((?:\\[:(?:${Object.keys(POSIX).join("|")}):\\]|[^[\\]\\\\/])+)\\]`);

/**
 * The bracket expression opening at `s[i]` of a pattern taken from a command: {end, source, named,
 * odd}, or null when no "]" can close it. Shells, find, grep and ripgrep agree on a class of plain
 * members; `named` ones hold `[:alpha:]` and the like. Everything else (`[]`, `[!]`, `[=a=]`, a
 * class left open) is `odd`: tools read it each their own way, so it stands for any run of
 * characters up to the last "]" of the segment, which holds every reading.
 */
export function bracketExpression(s, i) {
  const m = CLASS.exec(s.slice(i));
  // a range ending in a class name is read differently too
  if (m && !/.-\[:|:\]-./.test(m[2])) {
    const body = m[2].replace(/\[:([a-z]+):\]|\^/g, (c, name) => (name ? POSIX[name] : "\\^"));
    return { end: i + m[0].length - 1, source: `[${m[1] ? "^" : ""}${body}]`, named: m[2].includes("[:"), odd: false };
  }
  const slash = s.indexOf("/", i);
  const end = s.lastIndexOf("]", slash === -1 ? s.length : slash);
  return end > i ? { end, source: "[^/]*", named: false, odd: true } : null;
}

/** [regex source, last index] for the "[" of a command's glob, erring as `unreadable` says. */
function commandClass(g, i, unreadable) {
  const cls = bracketExpression(g, i);
  // an exclusion narrows what is judged: only a class every tool reads alike may do that
  if (unreadable === "none") return cls && !cls.odd && !cls.named ? [classSource(cls.source, unreadable), cls.end] : ["(?!)", cls?.end ?? i];
  if (!cls) return ["\\[", i];
  const source = classSource(cls.source, unreadable);
  // ripgrep reads no POSIX class: it closes at the first "]" and wants the next one in the name
  return [cls.named ? `(?:${source}|[^/]*\\])` : source, cls.end];
}

/** The same for a glob written in the policy: a well-formed class, else the first "]" closes. */
function policyClass(g, i) {
  const known = bracketExpression(g, i);
  if (known && !known.odd) return [classSource(known.source), known.end];
  const end = g.indexOf("]", i + 2);
  if (end === -1) return ["\\[", i];
  let cls = g.slice(i + 1, end);
  if (cls.startsWith("!")) cls = "^" + cls.slice(1);
  return ["[" + cls.replace(/\\/g, "\\\\") + "]", end];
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
      const [source, end] = unreadable ? commandClass(g, i, unreadable) : policyClass(g, i);
      re += source;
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
