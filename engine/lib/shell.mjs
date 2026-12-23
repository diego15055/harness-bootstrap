// A conservative model of POSIX shell syntax for the command policy. It never executes anything.
// Words keep their quoting: unquoted globs, `$VAR`, `$(…)`, backticks and `~` stay symbolic in
// `pat` (private-use markers) so the policy can resolve them against the environment and the
// filesystem, or treat them as unknown and fail closed. Redirections, heredocs, command
// substitutions and the keywords that hide a command (`do`, `then`, `{`…) are all surfaced.
import fs from "node:fs";
import { WIN, UNKNOWN, path, homedir, tmpdir, rootOf } from "./paths.mjs";
import { wideClass } from "./glob.mjs";

export { toAbs } from "./paths.mjs";
export { UNKNOWN };

export const STAR = "\uE001";
export const QMARK = "\uE002";
export const LB = "\uE003";
export const RB = "\uE004";
const BOPEN = "\uE006";
const BCOMMA = "\uE007";
const BCLOSE = "\uE008";
export const VAR = "\uE009";
export const VEND = "\uE00A";
const GLOB_MARK = /[\uE001-\uE004]/;
const ANY_MARK = /[\uE001-\uE00A]/;

// ------------------------------------------------------------------ lexer

/**
 * Tokens: { t: "w", v, pat, quoted, dyn } | { t: "op", v } | { t: "redir", op, fd, body? }.
 * `tokens.subs` lists the command substitutions found (they run too). A word has the ones in it as
 * `subs`, `edited` when it changes a value (${X/a/b}), `defaults` when it sets one (${X:=a}) and
 * `array` when it is a list (X=(a b)). A heredoc that expands has its text as a
 * word in `text`; with `heredoc`, `src` is such a text. With `operand`, `src` is the word of ${X:-word},
 * where operators are plain text.
 */
export function lex(src, { heredoc = false, operand = false } = {}) {
  const s = String(src);
  const tokens = [];
  const subs = [];
  const pending = [];
  let w = null;
  let heredocWanted = null;
  const word = () => (w ||= { t: "w", v: "", pat: "", quoted: false, dyn: false });
  const end = () => {
    if (!w) return;
    tokens.push(w);
    if (heredocWanted) {
      pending.push({ tok: heredocWanted, delim: w.v, quoted: w.quoted });
      heredocWanted = null;
    }
    w = null;
  };
  const lit = (text) => {
    word();
    w.v += text;
    w.pat += text;
  };
  const sub = (raw, inner) => {
    word();
    w.v += raw;
    w.pat += subPattern(inner);
    w.dyn = true;
    (w.subs ||= []).push(inner);
    subs.push(inner);
  };

  const readExpansion = (j, quoted = false) => {
    word();
    if (s[j] === "`") {
      let k = j + 1;
      let inner = "";
      while (k < s.length && s[k] !== "`") {
        if (s[k] === "\\" && k + 1 < s.length) {
          inner += s[k + 1];
          k += 2;
        } else inner += s[k++];
      }
      sub(s.slice(j, k + 1), inner);
      return k + 1;
    }
    const n = s[j + 1];
    if (n === "(") {
      const [inner, next] = balanced(s, j + 2);
      if (inner.startsWith("(")) {
        // $(( arithmetic )): a number, but substitutions inside still run
        w.v += s.slice(j, next);
        w.pat += UNKNOWN;
        w.dyn = true;
        subs.push(...lex(inner).subs);
      } else sub(s.slice(j, next), inner);
      return next;
    }
    if (n === "{") {
      const close = matchBrace(s, j + 2);
      const expr = s.slice(j + 2, close);
      const name = /^(?:[A-Za-z_][A-Za-z0-9_]*|\d+|[@*])/.exec(expr)?.[0];
      const op = name ? /^(::=|:?[-=?+])([\s\S]*)$/.exec(expr.slice(name.length)) : null;
      w.v += s.slice(j, close + 1);
      let inner = []; // each level is read once: reading it twice doubles the work at every level
      if (name && (expr === name || op?.[1].endsWith("?"))) w.pat += VAR + name + VEND;
      else if (op) {
        // ${X:-word} / ${X=word}: the value or the word; ${X:+word}: the word or nothing
        // inside double quotes, single ones are plain text too: "${X:='a'}"
        const words = quoted ? lex(unquoteDouble(op[2]), { heredoc: true }) : lex(op[2], { operand: true });
        inner = words.subs;
        const word = words.map((t) => t.pat).join(" ");
        const defaults = [...words.flatMap((t) => t.defaults || []), ...(op[1].endsWith("=") ? [[name, word]] : [])];
        if (defaults.length) (w.defaults ||= []).push(...defaults);
        w.pat += VAR + `${name}|${op[1].endsWith("+") ? "+" : "-"}${alternateId(word)}` + VEND;
      } else {
        w.pat += UNKNOWN;
        if (!/^#\w+$/.test(expr)) w.edited = true;
        inner = lex(expr.slice(name?.length || 0), { operand: true }).subs;
      }
      w.dyn = true;
      if (inner.length) (w.subs ||= []).push(...inner);
      subs.push(...inner);
      return close + 1;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(j + 1))?.[0];
    if (name) {
      w.v += "$" + name;
      w.pat += VAR + name + VEND;
      w.dyn = true;
      return j + 1 + name.length;
    }
    if (n && /[0-9@*]/.test(n)) {
      w.v += "$" + n;
      w.pat += VAR + n + VEND;
      w.dyn = true;
      return j + 2;
    }
    if (n && /[#?$!-]/.test(n)) {
      w.v += "$" + n;
      w.pat += UNKNOWN;
      w.dyn = true;
      return j + 2;
    }
    lit("$");
    return j + 1;
  };

  const readDouble = (j) => {
    word();
    w.quoted = true;
    const special = heredoc ? "$`\\\n" : '$`"\\\n';
    while (j < s.length && (heredoc || s[j] !== '"')) {
      if (s[j] === "\\" && j + 1 < s.length && special.includes(s[j + 1])) {
        if (s[j + 1] !== "\n") lit(s[j + 1]);
        j += 2;
      } else if (s[j] === "$" || s[j] === "`") j = readExpansion(j, true);
      else lit(s[j++]);
    }
    return j + 1;
  };

  const readOperator = (j, fd) => {
    const op = ["<<<", "<<-", "&>>", "<<", "<>", "<&", ">>", ">|", ">&", "&>", "&&", "||", ";;", "|&", "<", ">", ";", "&", "|", "(", ")"].find((o) => s.startsWith(o, j));
    if (op === "<<" || op === "<<-") {
      const tok = { t: "redir", op: "heredoc", strip: op === "<<-", body: "" };
      tokens.push(tok);
      heredocWanted = tok;
    } else if (["<<<", "<", ">", ">>", ">|", "<>", "&>", "&>>", ">&", "<&"].includes(op)) {
      tokens.push({ t: "redir", op: op === "<<<" ? "herestring" : op, fd });
    } else tokens.push({ t: "op", v: op });
    return j + op.length;
  };

  const readHeredocs = (j) => {
    for (const h of pending.splice(0)) {
      let body = "";
      let line = "";
      while (j < s.length) {
        let eol = s.indexOf("\n", j);
        if (eol === -1) eol = s.length;
        let slashes = 0;
        while (eol - slashes > j && s[eol - slashes - 1] === "\\") slashes++;
        line += s.slice(j, eol);
        j = eol + 1;
        // a line that ends in a backslash goes on in the next one: only the whole can be the delimiter
        if (!h.quoted && j < s.length && slashes % 2) {
          line = line.slice(0, -1);
          continue;
        }
        if ((h.tok.strip ? line.replace(/^\t+/, "") : line) === h.delim) break;
        body += line + "\n";
        line = "";
      }
      h.tok.body = body;
      // an unquoted delimiter expands the body: substitutions in it run
      if (!h.quoted) {
        const text = lex(body, { heredoc: true });
        h.tok.text = text[0];
        subs.push(...text.subs);
      }
    }
    return j;
  };

  let i = heredoc ? readDouble(0) : 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\n") {
      end();
      tokens.push({ t: "op", v: ";" });
      i = pending.length ? readHeredocs(i + 1) : i + 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") {
      end();
      i++;
      continue;
    }
    if (ch === "#" && !w && !operand) {
      while (i < s.length && s[i] !== "\n") i++;
      continue;
    }
    if (ch === "\\") {
      if (s[i + 1] === "\n") {
        i += 2;
        continue;
      }
      word();
      w.quoted = true;
      lit(s[i + 1] ?? "");
      i += 2;
      continue;
    }
    if (ch === "'") {
      word();
      w.quoted = true;
      const close = s.indexOf("'", i + 1);
      lit(close === -1 ? s.slice(i + 1) : s.slice(i + 1, close));
      i = close === -1 ? s.length : close + 1;
      continue;
    }
    if (ch === "$" && s[i + 1] === "'") {
      // ANSI-C quoting: $'…'
      word();
      w.quoted = true;
      let j = i + 2;
      while (j < s.length && s[j] !== "'") {
        if (s[j] === "\\" && j + 1 < s.length) {
          const [text, len] = ansiEscape(s, j + 1);
          lit(text);
          j += 1 + len;
        } else lit(s[j++]);
      }
      i = j + 1;
      continue;
    }
    if (ch === '"') {
      i = readDouble(i + 1);
      continue;
    }
    if (ch === "$" && s[i + 1] === '"') {
      // $"…": a locale-translated string, i.e. a double-quoted one
      i = readDouble(i + 2);
      continue;
    }
    if (ch === "$" || ch === "`") {
      i = readExpansion(i);
      continue;
    }
    if (ch === "(" && w && !w.quoted && /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=$/.test(w.v)) {
      // X=(a b): the words are the values of X, not a command
      const [inner, next] = balanced(s, i + 1);
      const items = lex(inner);
      w.v += s.slice(i, next);
      w.pat += UNKNOWN;
      w.dyn = true;
      w.array = items.filter((t) => t.t === "w");
      subs.push(...items.subs);
      i = next;
      continue;
    }
    if ((ch === "<" || ch === ">") && s[i + 1] === "(") {
      // process substitution <(cmd) / >(cmd): the word is a /dev/fd path; the command runs
      const [inner, next] = balanced(s, i + 2);
      word();
      w.v += s.slice(i, next);
      w.pat += "/dev/fd/63";
      w.proc = { op: ch, script: inner };
      subs.push(inner);
      i = next;
      continue;
    }
    if (ch === "(" && w && /[!@+*?]$/.test(w.v)) {
      // extglob !(x) @(a|b) / zsh qualifiers *(D): a pattern we do not model → unknown part
      const [inner, next] = balanced(s, i + 1);
      const last = w.v[w.v.length - 1];
      const mark = { "*": STAR, "?": QMARK }[last] ?? last;
      if (w.pat.endsWith(mark)) w.pat = w.pat.slice(0, -mark.length);
      w.v += `(${inner})`;
      w.pat += UNKNOWN;
      i = next;
      continue;
    }
    if (";&|()<>".includes(ch) && !operand) {
      let fd = null;
      if ((ch === "<" || ch === ">") && w && !w.quoted && !w.dyn && /^\d+$/.test(w.v)) {
        fd = w.v;
        w = null;
      } else end();
      i = readOperator(i, fd);
      continue;
    }
    word();
    const mark = { "*": STAR, "?": QMARK, "[": LB, "]": RB, "{": BOPEN, ",": BCOMMA, "}": BCLOSE }[ch];
    if (mark) {
      w.v += ch;
      w.pat += mark;
    } else if (ch === "~" && w.v === "" && /^(?:$|[/\s;&|<>)])/.test(s.slice(i + 1, i + 2))) {
      w.v += ch;
      w.pat += VAR + "HOME" + VEND;
    } else {
      w.v += ch;
      w.pat += ch;
    }
    i++;
  }
  end();
  if (pending.length) readHeredocs(s.length);
  tokens.subs = subs;
  return tokens;
}

/** One ANSI-C escape ($'\x63at'): [text, chars consumed after the backslash]. */
function ansiEscape(s, k) {
  const c = s[k];
  const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v", "\\": "\\", "'": "'", '"': '"', "?": "?" };
  if (c in simple) return [simple[c], 1];
  let m;
  if ((m = /^x([0-9a-fA-F]{1,2})/.exec(s.slice(k)))) return [String.fromCharCode(parseInt(m[1], 16)), m[0].length];
  if ((m = /^u([0-9a-fA-F]{1,4})/.exec(s.slice(k)))) return [String.fromCharCode(parseInt(m[1], 16)), m[0].length];
  if ((m = /^U([0-9a-fA-F]{1,8})/.exec(s.slice(k)))) return [String.fromCodePoint(Math.min(parseInt(m[1], 16), 0x10ffff)), m[0].length];
  if ((m = /^[0-7]{1,3}/.exec(s.slice(k)))) return [String.fromCharCode(parseInt(m[0], 8)), m[0].length];
  if ((m = /^c(.)/.exec(s.slice(k)))) return [String.fromCharCode(m[1].charCodeAt(0) & 31), 2];
  return ["\\" + c, 1];
}

/** Text between `(` (already consumed) and its matching `)`; returns [inner, indexAfter]. */
function balanced(s, start) {
  let depth = 1;
  let q = null;
  for (let j = start; j < s.length; j++) {
    const c = s[j];
    if (q) {
      if (c === "\\" && q !== "'") j++;
      else if (c === q) q = null;
      continue;
    }
    if (c === "\\") j++;
    else if (c === "'" || c === '"' || c === "`") q = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return [s.slice(start, j), j + 1];
  }
  return [s.slice(start), s.length];
}

/** Text without its double quotes, except those of a $(…) in it. */
function unquoteDouble(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith("$(", i)) {
      const next = balanced(s, i + 2)[1];
      out += s.slice(i, next);
      i = next - 1;
    } else if (s[i] === "\\") out += s.slice(i, ++i + 1);
    else if (s[i] !== '"') out += s[i];
  }
  return out;
}

function matchBrace(s, start) {
  let depth = 1;
  for (let j = start; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j;
  }
  return s.length;
}

/** What a command substitution stands for, when it is a well-known path. */
function subPattern(inner) {
  const t = inner.trim();
  if (/^pwd(?:\s+-[LP])?$/.test(t)) return VAR + "PWD" + VEND;
  if (/^git\s+rev-parse\s+--show-toplevel$/.test(t)) return VAR + "__TOPLEVEL__" + VEND;
  if (/^mktemp\b/.test(t)) return VAR + "__TMP__" + VEND + "/" + UNKNOWN;
  const which = /^(?:which|command\s+-v|type\s+-[Pp])\s+([\w.+-]+)$/.exec(t);
  if (which) return which[1];
  return UNKNOWN;
}

// ------------------------------------------------------------------ parser

const CLOSES = { "}": ["{"], fi: ["if"], done: ["while", "until", "for", "select"], esac: ["case"] };
const OPENS = new Set(Object.values(CLOSES).flat());
const REPEATS = new Set(["while", "until", "for", "select", "{"]); // `{` may be the body of a function
const BETWEEN = new Set(["!", "do", "then", "else", "elif", "time", "coproc"]);

/**
 * Simple commands in order. Segment: { words, redirs: [{op, fd, word?, body?}], pipedFrom, from }.
 * `from` is what a pipe connects to its input: the segments that write to it, for the command itself or
 * for the group it is in (`… | (cd x; sh)`), and undefined when there is no pipe. `outer` are the
 * redirections of the groups around it (`{ sh; } <<< …`). `repeated`: in a loop or a function; `sure`: it
 * runs, once, in this shell.
 */
export function parse(src) {
  const toks = lex(src);
  const segments = [];
  const groups = [];
  let unit = []; // what a pipe right here would read: the last command, or the group that just ended
  let cur = { words: [], redirs: [], pipedFrom: false, after: ";" };
  const open = (kind) => groups.push({ kind, start: segments.length, from: cur.from });
  const close = (kinds) => {
    if (!kinds.includes(groups.at(-1)?.kind)) return null;
    const all = segments.slice(groups.pop().start);
    unit = all.filter((x) => !x.into);
    return all;
  };
  const redirect = (all, redirs) => {
    if (redirs.length) for (const x of all || []) (x.outer ||= []).push(...redirs);
  };
  const flush = (op) => {
    if (op === ";" && cur.pipedFrom && !cur.words.length && !cur.redirs.length) return; // `a |` goes on in the next line
    if (cur.words.length || cur.redirs.length) {
      const closing = [];
      for (const t of cur.words) {
        if (t.quoted || !(OPENS.has(t.v) || CLOSES[t.v] || BETWEEN.has(t.v))) break;
        if (OPENS.has(t.v)) open(t.v);
        else if (CLOSES[t.v]) closing.push(CLOSES[t.v]);
      }
      cur.repeated = groups.some((g) => REPEATS.has(g.kind));
      cur.sure = !groups.length && !cur.pipedFrom && cur.after === ";" && [";", "&&", "||"].includes(op);
      segments.push(cur);
      if (cur.words.length) unit = [cur];
      else redirect(cur.group, cur.redirs);
      for (const kinds of closing) redirect(close(kinds), cur.redirs);
    }
    let group = null;
    if (op === "(") open("(");
    else if (op === ")") group = close(["("]);
    const piped = op === "|" || op === "|&";
    if (piped) for (const x of unit) x.into = true;
    cur = { words: [], redirs: [], pipedFrom: piped, after: op, from: piped ? unit : groups.at(-1)?.from, group };
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === "op") flush(t.v);
    else if (t.t === "redir") {
      const target = toks[i + 1]?.t === "w" ? toks[++i] : null;
      cur.redirs.push({ op: t.op, fd: t.fd, word: target, body: t.body, text: t.text });
    } else cur.words.push(t);
  }
  flush(";");
  return { segments, subs: toks.subs };
}

const KEYWORDS = new Set(["!", "{", "}", "do", "done", "then", "else", "elif", "if", "fi", "while", "until", "coproc", "esac", "in", "function"]);
const DECLARE = new Set(["export", "declare", "local", "readonly", "typeset"]);
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;

// Wrappers that run another command: option values they take, positional args they consume.
const PREFIX = {
  sudo: { opts: ["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U", "-T", "--user", "--group", "--host", "--prompt", "--chdir", "--role", "--type", "--other-user", "--close-from", "--command-timeout"], chdir: ["-D", "--chdir"] },
  doas: { opts: ["-u", "-C"] },
  env: { opts: ["-u", "--unset", "-C", "--chdir", "-S", "--split-string"], chdir: ["-C", "--chdir"], split: ["-S", "--split-string"], assigns: true },
  nice: { opts: ["-n", "--adjustment"] },
  nohup: {},
  time: { opts: ["-f", "-o", "--format", "--output"] },
  command: {},
  builtin: {},
  exec: { opts: ["-a"] },
  timeout: { opts: ["-s", "-k", "--signal", "--kill-after"], positional: 1 },
  stdbuf: { opts: ["-i", "-o", "-e"] },
  ionice: { opts: ["-c", "-n", "-p"] },
  setsid: {},
  unbuffer: {},
  caffeinate: { opts: ["-t", "-w"] },
  chronic: {},
  watch: { opts: ["-n", "--interval"] },
  flock: { opts: ["-w", "-E", "--timeout", "--conflict-exit-code"], positional: 1 },
  chrt: { positional: 1 },
  taskset: { positional: 1 },
  xargs: { opts: ["-I", "-n", "-P", "-L", "-d", "-a", "-E", "-s", "--max-args", "--max-procs", "--delimiter", "--arg-file", "--max-lines", "--eof", "--max-chars"], reads: ["-a", "--arg-file"], xargs: true },
  busybox: {},
  wsl: { opts: ["-d", "--distribution", "-u", "--user", "--cd", "--shell-type"], chdir: ["--cd"] },
  // package runners execute the command that follows
  npx: { opts: ["-p", "--package", "--prefix", "-w", "--workspace"] },
  bunx: { opts: ["-p", "--package"] },
  pnpx: {},
  uvx: { opts: ["--from", "--with", "-p", "--python", "--index", "--index-url", "--env-file"], reads: ["--env-file"] },
  "pipx-run": {},
};

// Two-word runners: `pnpm exec eslint`, `uv run python`, `bundle exec rubocop`.
const RUNNERS = {
  pnpm: { sub: ["exec", "dlx"], opts: ["-C", "--dir", "-F", "--filter", "--package"] },
  yarn: { sub: ["exec", "dlx", "run"], opts: ["-p", "--package", "--cwd"] },
  npm: { sub: ["exec", "x"], opts: ["-p", "--package", "-w", "--workspace", "--prefix"] },
  bun: { sub: ["x", "exec"], opts: ["--cwd"] },
  uv: { sub: ["run", "tool"], opts: ["--with", "--from", "-p", "--python", "--project", "--directory", "--package", "--index", "--env-file"], reads: ["--env-file"], subsub: { tool: ["run"] } },
  poetry: { sub: ["run"], opts: ["-C", "--directory", "-P", "--project"] },
  pdm: { sub: ["run"], opts: ["-p", "--project"] },
  hatch: { sub: ["run"], opts: ["-e", "--env"] },
  rye: { sub: ["run"], opts: [] },
  pipx: { sub: ["run"], opts: ["--spec", "--python"] },
  bundle: { sub: ["exec"], opts: ["--gemfile"] },
  pixi: { sub: ["run", "exec"], opts: ["-e", "--environment", "--manifest-path"] },
  conda: { sub: ["run"], opts: ["-n", "--name", "-p", "--prefix"] },
  mise: { sub: ["exec", "x"], opts: [] },
  asdf: { sub: ["exec"], opts: [] },
  direnv: { sub: ["exec"], opts: [], positional: 1 },
  dotenv: { sub: [], opts: ["-e", "-v", "-c"], reads: ["-e"], dashdash: true },
};

/** The program a command word runs. Windows ignores letter case and adds the extension itself. */
export function commandName(word) {
  const base = path.basename(word);
  return WIN ? base.toLowerCase().replace(/(?<=.)\.(?:exe|cmd|bat|com|ps1)$/, "") : base;
}

const valueOf = (t) => ({ ...t, v: t.v.slice(t.v.indexOf("=") + 1), pat: t.pat.slice(t.pat.indexOf("=") + 1) });

/**
 * What a segment does, structurally: { kind: "cmd"|"assign"|"loop"|"none", assigns, cmd, words,
 * args, chdir (words), xargs, split (scripts from env -S), sets (variables env gives), loopVar, loopValues }.
 * An assignment is [name, pattern, token, added (+=)]. `named` are the words of a declaration whose
 * variable is only known at run time (export "$X"), `reference` a declare -n.
 */
export function analyze(seg) {
  const w = [...seg.words];
  let declares = false;
  const out = { assigns: [], named: [], reference: false, sets: [], chdir: [], reads: [], xargs: false, split: [], prefixes: [], alts: [] };
  while (w.length) {
    const head = w[0];
    const v = head.v;
    if (!head.quoted && !declares && KEYWORDS.has(v)) {
      w.shift();
      continue;
    }
    if (!head.quoted && (v === "for" || v === "select")) {
      return { ...out, kind: "loop", loopVar: w[1]?.v, loopValues: w[2]?.v === "in" ? w.slice(3).map((x) => x.pat) : [UNKNOWN] };
    }
    if (!head.quoted && v === "case") return { ...out, kind: "none" };
    if (ASSIGN.test(v)) {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(v)[0];
      const value = valueOf(head);
      out.assigns.push([name, value.pat, value, ASSIGN.exec(v)[0].endsWith("+=")]);
      w.shift();
      continue;
    }
    if (declares) {
      if (head.dyn) out.named.push(head);
      w.shift();
      continue;
    }
    if (DECLARE.has(v)) {
      w.shift();
      declares = true;
      if (/^(?:declare|typeset|local)$/.test(v)) out.reference = w.some((t) => /^-\w*n/.test(t.v));
      continue;
    }
    const base = commandName(v);
    const runner = RUNNERS[base];
    const runSub = runner && (runner.sub.includes(w[1]?.v) ? 1 : runner.dashdash ? 0 : -1);
    const p = PREFIX[base] ?? (runSub >= 0 ? runner : null);
    if (p) {
      out.prefixes.push(base);
      w.shift();
      if (runSub > 0) {
        const sub = w.shift().v;
        if (runner.subsub?.[sub]?.includes(w[0]?.v)) w.shift();
      }
      while (w.length && w[0].v.startsWith("-") && w[0].v !== "-" && w[0].v !== "--") {
        const t = w.shift();
        const o = t.v;
        const eq = o.indexOf("=");
        let name = eq > 0 && o.startsWith("--") ? o.slice(0, eq) : o;
        let val = null;
        if (eq > 0 && o.startsWith("--")) val = { v: o.slice(eq + 1), pat: o.slice(eq + 1) };
        else if (p.opts?.includes(name)) val = w.shift();
        else if (p.xargs && /^-I./.test(name)) val = { v: name.slice(2), pat: name.slice(2) };
        else if (!o.startsWith("--")) {
          // a short cluster: flags, then at most one option whose value is attached or next (-iu root, -a.env)
          for (let j = 1; j < o.length; j++) {
            if (!p.opts?.includes("-" + o[j])) continue;
            name = "-" + o[j];
            const rest = o.slice(j + 1);
            if (!rest && j > 1 && w.length) out.alts.push([...w]);
            val = rest ? { v: rest, pat: t.pat.endsWith(rest) ? t.pat.slice(t.pat.length - rest.length) : rest, dyn: t.dyn } : w.shift() ?? null;
            break;
          }
        }
        if (val && p.chdir?.includes(name)) out.chdir.push(val);
        if (val && p.reads?.includes(name)) out.reads.push(val);
        if (val && p.split?.includes(name)) out.split.push(val.v);
        if (p.xargs && (name === "-I" || name.startsWith("-I"))) out.xargsRepl = val?.v || "{}";
        if (p.xargs && (name === "-i" || name === "--replace")) out.xargsRepl = val?.v || "{}";
      }
      if (w[0]?.v === "--") w.shift();
      if (p.assigns) while (w.length && ASSIGN.test(w[0].v)) out.sets.push([w[0].v.split(/\+?=/, 1)[0], valueOf(w.shift())]);
      for (let k = 0; k < (p.positional || 0); k++) w.shift();
      if (p.xargs) out.xargs = true;
      continue;
    }
    break;
  }
  if (out.xargsRepl) {
    // xargs -I{}: the placeholder becomes the input; it is not appended
    for (let k = 0; k < w.length; k++) w[k] = replacePlaceholder(w[k], out.xargsRepl);
    out.xargs = false;
  }
  if (!w.length) return { ...out, kind: out.assigns.length ? "assign" : "none", words: [], args: [] };
  return { ...out, kind: "cmd", cmd: commandName(w[0].v), words: w, args: w.slice(1) };
}

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const asPattern = (t) => t.replace(/\*/g, STAR).replace(/\?/g, QMARK).replace(/\[/g, LB).replace(/\]/g, RB).replace(/\{/g, BOPEN).replace(/,/g, BCOMMA).replace(/\}/g, BCLOSE);

/** Replace an input placeholder (`{}` of xargs -I / find -exec) by "some computed value". */
export function replacePlaceholder(tok, marker, value = UNKNOWN) {
  if (!tok.v.includes(marker)) return tok;
  const rxV = new RegExp(escapeRe(marker), "g");
  const rxP = new RegExp(`${escapeRe(marker)}|${escapeRe(asPattern(marker))}`, "g");
  return { ...tok, v: tok.v.replace(rxV, "$__HARNESS_INPUT__"), pat: tok.pat.replace(rxP, () => value), dyn: true };
}

/** Non-option arguments (`--` ends options). */
export function plainArgs(args) {
  const out = [];
  let opts = true;
  for (const a of args) {
    if (opts && a.v === "--" && !a.quoted) {
      opts = false;
      continue;
    }
    if (opts && a.v.startsWith("-") && a.v !== "-" && !a.quoted) continue;
    out.push(a);
  }
  return out;
}

// Global options that sit between a tool and its subcommand (`git -C . push`, `kubectl -n x delete`).
// `value`: options taking a separate value. `anywhere`: also accepted after the subcommand.
// Leading options not listed are treated as flags (terraform -chdir=x, git --no-pager).
const GLOBAL_OPTS = {
  git: { value: ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path", "--list-cmds"] },
  kubectl: { anywhere: true, value: ["-n", "--namespace", "--context", "--kubeconfig", "--cluster", "--user", "-s", "--server", "--token", "--as", "--as-group", "--as-uid", "--request-timeout", "--certificate-authority", "--client-certificate", "--client-key", "--tls-server-name", "--cache-dir", "-v", "--v", "-l", "--selector"] },
  oc: { anywhere: true, value: ["-n", "--namespace", "--context", "--kubeconfig", "--cluster", "--user", "-s", "--server", "--token", "--as"] },
  helm: { anywhere: true, value: ["-n", "--namespace", "--kube-context", "--kubeconfig", "--kube-apiserver", "--kube-token", "--kube-as-user", "--registry-config", "--repository-config", "--repository-cache"] },
  docker: { value: ["-H", "--host", "-c", "--context", "--config", "-l", "--log-level", "--tlscacert", "--tlscert", "--tlskey"] },
  podman: { value: ["--url", "-c", "--connection", "--root", "--runroot", "--log-level", "--storage-driver"] },
  npm: { value: ["--prefix", "-w", "--workspace", "--userconfig", "--globalconfig", "--cache", "--registry", "--loglevel"] },
  pnpm: { value: ["-C", "--dir", "-F", "--filter", "--workspace-dir", "--reporter", "--loglevel"] },
  yarn: { value: ["--cwd", "--cache-folder", "--modules-folder"] },
  bun: { value: ["--cwd", "-c", "--config"] },
  aws: { anywhere: true, value: ["--profile", "--region", "--endpoint-url", "--output", "--query", "--ca-bundle", "--cli-read-timeout", "--cli-connect-timeout", "--color"] },
  gcloud: { anywhere: true, value: ["--project", "--account", "--configuration", "--impersonate-service-account", "--verbosity", "--format", "--billing-project"] },
  az: { anywhere: true, value: ["--subscription", "--output", "-o", "--query"] },
  gh: { value: ["-R", "--repo"] },
  cargo: { value: ["--manifest-path", "-Z", "--config", "--color", "-C"] },
  pulumi: { value: ["-C", "--cwd", "-s", "--stack"] },
  cdk: { value: ["-a", "--app", "--profile", "-c", "--context"] },
  poetry: { value: ["-C", "--directory", "-P", "--project"] },
  terraform: { value: [] },
  tofu: { value: [] },
  terragrunt: { value: ["--terragrunt-working-dir", "--working-dir"] },
  psql: { anywhere: true, value: ["-h", "--host", "-p", "--port", "-U", "--username", "-d", "--dbname", "-v", "--set", "--variable", "-P", "--pset", "-o", "--output", "-L", "--log-file"] },
};

export const hasSubcommands = (cmd) => cmd !== "psql" && cmd in GLOBAL_OPTS;

/** argv (strings) without the tool's global options, so rules see `git push`, `kubectl delete`. */
export function stripGlobalOptions(cmd, args) {
  const spec = GLOBAL_OPTS[cmd];
  if (!spec) return args;
  const out = [];
  let leading = true;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const isOpt = a.length > 1 && a.startsWith("-") && a !== "--";
    if (isOpt) {
      const eq = a.indexOf("=");
      const name = eq > 0 ? a.slice(0, eq) : a;
      const listed = spec.value.includes(name);
      const attached = !listed && /^-[a-zA-Z]/.test(a) && a.length > 2 && spec.value.includes(a.slice(0, 2));
      if (leading || (spec.anywhere && (listed || attached))) {
        if (listed && eq < 0) i++;
        continue;
      }
    } else leading = false;
    out.push(a);
  }
  return out;
}

/** Values of a global option (`git -C a -C b` → ["a", "b"]). */
export function globalOptionValues(args, names) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.v.startsWith("-")) break;
    if (names.includes(a.v) && args[i + 1]) out.push(args[++i]);
    else {
      const eq = a.v.indexOf("=");
      if (eq > 0 && names.includes(a.v.slice(0, eq))) out.push({ v: a.v.slice(eq + 1), pat: a.pat.slice(a.pat.indexOf("=") + 1) });
    }
  }
  return out;
}

// ------------------------------------------------------------------ resolution

const DEFAULT_IFS = " \t\n";

/**
 * Substitute variables in a word pattern. `env`: Map name → pattern[] (assignments, loop
 * variables, `read` targets seen earlier in the command). Unknown variables become UNKNOWN.
 * Substituted text may glob when unquoted, so its glob characters become markers.
 */
const ALTERNATES = [];
const alternateIds = new Map();
function alternateId(word) {
  if (!alternateIds.has(word)) alternateIds.set(word, ALTERNATES.push(word) - 1);
  return alternateIds.get(word);
}

/** The word of ${X:-word}, from the number that stands for it in a pattern. */
export const alternateWord = (id) => ALTERNATES[Number(id)];

export function substitute(pat, env, { cwd, root, depth = 0 } = {}) {
  let alts = [""];
  const re = new RegExp(`${VAR}([^${VEND}]*)${VEND}`, "g");
  let last = 0;
  let m;
  const append = (vals) => {
    const next = [];
    for (const a of alts) for (const v of vals) next.push(a + v);
    alts = next.length > 16 ? [UNKNOWN] : next;
  };
  while ((m = re.exec(pat))) {
    append([pat.slice(last, m.index)]);
    last = m.index + m[0].length;
    const bar = m[1].indexOf("|");
    const name = bar === -1 ? m[1] : m[1].slice(0, bar);
    let vals;
    if (env?.has(name)) vals = depth < 3 ? env.get(name).flatMap((v) => substitute(v, env, { cwd, root, depth: depth + 1 })) : [UNKNOWN];
    else if (name === "HOME") vals = [homedir()];
    else if (name === "PWD") vals = [cwd || process.cwd()];
    else if (WIN && name.toLowerCase() === "null") vals = ["/dev/null"]; // PowerShell: 2>$null
    else if (name === "IFS") vals = [DEFAULT_IFS];
    else if (name === "__TOPLEVEL__") vals = [root || cwd || process.cwd()];
    else if (name === "__TMP__") vals = [tmpdir()];
    else if (name !== "OLDPWD" && name !== "_" && !name.startsWith("__HARNESS") && typeof process.env[name] === "string") vals = [process.env[name]];
    else vals = [UNKNOWN];
    if (bar !== -1) {
      const word = ALTERNATES[Number(m[1].slice(bar + 2))];
      const alt = word == null || depth >= 3 ? [UNKNOWN] : substitute(word, env, { cwd, root, depth: depth + 1 });
      vals = m[1][bar + 1] === "+" ? [...alt, ""] : [...vals, ...alt];
    }
    append(vals.map(globbable));
  }
  append([pat.slice(last)]);
  return alts;
}

const globbable = (v) => v.replace(/\*/g, STAR).replace(/\?/g, QMARK).replace(/\[/g, LB).replace(/\]/g, RB);

/** Brace expansion over unquoted `{a,b}` and `{1..3}` / `{a..e}` markers. */
export function braceExpand(pat) {
  const m = new RegExp(`^([\\s\\S]*?)${BOPEN}([^${BOPEN}${BCLOSE}]*)${BCLOSE}([\\s\\S]*)$`).exec(pat);
  if (!m) return [restore(pat)];
  const [, pre, body, post] = m;
  let opts = null;
  if (body.includes(BCOMMA)) opts = body.split(BCOMMA);
  else {
    const seq = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/.exec(body);
    if (seq) opts = sequence(seq[1], seq[2], Number(seq[3] || 1));
  }
  if (!opts) return braceExpand(`${pre}{${body}}${post}`);
  const out = [...new Set(opts.flatMap((o) => braceExpand(pre + o + post)))];
  return out.length > 64 ? [pre.length || post.length ? UNKNOWN : UNKNOWN] : out;
}

function sequence(a, b, step) {
  const num = /^-?\d+$/.test(a) && /^-?\d+$/.test(b);
  const from = num ? Number(a) : a.charCodeAt(0);
  const to = num ? Number(b) : b.charCodeAt(0);
  const inc = Math.max(1, Math.abs(step || 1)) * (to >= from ? 1 : -1);
  const out = [];
  for (let x = from; inc > 0 ? x <= to : x >= to; x += inc) {
    out.push(num ? String(x) : String.fromCharCode(x));
    if (out.length > 65) break;
  }
  return out;
}

function restore(p) {
  return p.replaceAll(BOPEN, "{").replaceAll(BCOMMA, ",").replaceAll(BCLOSE, "}");
}

/** A pattern as the literal text the shell would pass when nothing matches (markers shown as typed). */
export function literal(p) {
  return restore(p).replaceAll(STAR, "*").replaceAll(QMARK, "?").replaceAll(LB, "[").replaceAll(RB, "]").replaceAll(UNKNOWN, "*").replace(new RegExp(`${VAR}([^${VEND}|]*)[^${VEND}]*${VEND}`, "g"), "$$$1");
}

export const isPattern = (p) => ANY_MARK.test(p);
export const hasUnknown = (p) => p.includes(UNKNOWN);
export const hasGlob = (p) => GLOB_MARK.test(p);

/** Regex source for a pattern: UNKNOWN is anything (slashes included), globs stay within a segment. */
function patternRegex(p) {
  // what wideClass reads, index for index: a quoted bracket is not syntax there
  const typed = p.replace(/[[\]\\]/g, "\\").replaceAll(LB, "[").replaceAll(RB, "]").replaceAll(STAR, "*").replaceAll(QMARK, "?");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === UNKNOWN) re += ".*";
    else if (c === STAR) re += "[^/]*";
    else if (c === QMARK) re += "[^/]";
    else if (c === LB) {
      let [source, end] = wideClass(typed, i);
      // a value only known at run time may close the class, or hold what does
      const runtime = p.lastIndexOf(UNKNOWN);
      if (runtime > i && (end === i || p.indexOf(UNKNOWN, i) < end)) [source, end] = [".*", Math.max(end, runtime)];
      re += source;
      i = end;
    } else if (c === RB) re += "\\]";
    else re += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return re;
}

/**
 * Bash pathname expansion of an absolute pattern without UNKNOWN. Dotfiles need a literal leading
 * dot unless `dot`; a `**` segment also matches nested directories (globstar/zsh, conservatively).
 */
export function shellGlob(abs, { dot = false, limit = 2000 } = {}) {
  const root = rootOf(abs);
  let dirs = [root];
  let truncated = false;
  for (const comp of abs.slice(root.length).split("/").filter(Boolean)) {
    if (!GLOB_MARK.test(comp)) {
      dirs = dirs.map((d) => path.join(d, comp));
      continue;
    }
    const next = [];
    if (comp === STAR + STAR) {
      for (const d of dirs) {
        next.push(d);
        const tree = walkTree(d, { limit, all: true });
        if (tree.truncated) truncated = true;
        for (const e of tree) if (isDirectory(e) && (dot || !/\/\./.test(e.slice(d.length)))) next.push(e);
      }
    } else {
      const re = new RegExp(`^${patternRegex(comp)}$`, WIN ? "i" : "");
      for (const d of dirs) {
        let names;
        try {
          names = fs.readdirSync(d);
        } catch {
          continue;
        }
        for (const n of names) {
          if (n.startsWith(".") && !comp.startsWith(".") && !dot) continue;
          if (re.test(n)) next.push(path.join(d, n));
          if (next.length >= limit) {
            truncated = true;
            break;
          }
        }
      }
    }
    dirs = next;
    if (!dirs.length) break;
  }
  const out = dirs.filter(existsLink);
  // more matches than the limit: callers must not treat the list as complete
  out.truncated = truncated;
  return out;
}

function existsLink(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * For a pattern with UNKNOWN parts: the deepest literal directory to search from and a regex
 * over absolute paths. `subtree`: also match everything below a match (rm -r $X).
 */
export function unknownMatcher(abs, { subtree = false } = {}) {
  const first = abs.search(ANY_MARK);
  const root = rootOf(abs);
  const dir = abs.slice(0, abs.lastIndexOf("/", first));
  const prefix = abs.startsWith(UNKNOWN) || first <= 0 ? "/" : dir.length < root.length ? root : dir;
  return { prefix, re: new RegExp(`^${patternRegex(abs)}${subtree ? "(?:/.*)?" : ""}$`, WIN ? "i" : "") };
}

const HEAVY_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "target", "vendor", ".venv", "venv", "__pycache__", "coverage", ".turbo", ".cache", ".gradle", "Pods", "DerivedData", ".terraform"]);

/**
 * Bounded walk: absolute paths of files and directories under `dir` (hidden included; heavy
 * dependency/build directories are listed but not entered). `truncated` is set on the result.
 */
export function walkTree(dir, { limit = 20000, cache, all = false } = {}) {
  // all: descend dependency/build directories too (only .git is listed, not entered)
  const key = `${dir}|${all}`;
  if (cache?.has(key)) return cache.get(key);
  const out = [];
  const dirs = new Set();
  const links = new Set();
  const skipped = [];
  const stack = [dir];
  while (stack.length && out.length < limit) {
    const d = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      out.push(p);
      if (e.isDirectory()) {
        dirs.add(p);
        if (all ? e.name !== ".git" : !HEAVY_DIRS.has(e.name)) stack.push(p);
        else skipped.push(p);
      } else if (e.isSymbolicLink()) links.add(p);
      if (out.length >= limit) break;
    }
  }
  out.dirs = dirs;
  out.links = links;
  out.skipped = skipped;
  out.truncated = stack.length > 0 || out.length >= limit;
  cache?.set(key, out);
  return out;
}

export { isDirectory, HEAVY_DIRS, asPattern };
