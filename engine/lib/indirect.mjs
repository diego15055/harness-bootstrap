// Command lines that reach a program as data: the value of an option, of a git setting or of an
// environment variable, an operand of a tool that runs it, or a string in inline code. This module
// finds them; policy.mjs judges each one like a command typed on its own.

/** A word without its first n characters. */
export const cut = (t, n) => ({ ...t, v: t.v.slice(n), pat: t.pat.slice(n) });
const before = (text, t) => ({ ...t, v: text + t.v, pat: text + t.pat });
const spaced = (t) => /\s/.test(t.v);

/** Several words as the one line a shell would receive. */
export const joinToks = (toks) => ({ v: toks.map((t) => t.v).join(" "), pat: toks.map((t) => t.pat).join(" "), quoted: true, dyn: toks.some((t) => t.dyn) });

/**
 * Values of options, given as `-x v`, `-xv`, `-ix v`, `--name v` or `--name=v`. A shortened long option
 * (`--exe`) counts too: git and GNU programs accept it.
 */
export function optionValues(args, names) {
  const out = [];
  for (let i = 0; i < args.length && args[i].v !== "--"; i++) {
    const v = args[i].v;
    if (!/^-./.test(v)) continue;
    const eq = v.indexOf("=");
    const name = eq > 0 ? v.slice(0, eq) : v;
    for (const n of names) {
      let val = null;
      if (n.startsWith("--")) {
        if (name === n || (name.length > 2 && n.startsWith(name))) val = eq > 0 ? cut(args[i], eq + 1) : args[i + 1];
      } else if (!v.startsWith("--")) {
        if (v.startsWith(n) && v.length > n.length) val = cut(args[i], n.length);
        else if (/^-[A-Za-z]+$/.test(v) && v.endsWith(n[1])) val = args[i + 1];
      }
      if (val) out.push(val);
    }
  }
  return out;
}

// ------------------------------------------------------------------ environment and git settings

const ENV = /^(?:(?:\w+_)?(?:EDITOR|VISUAL|PAGER|BROWSER|ASKPASS|SSH_COMMAND|EXTERNAL_DIFF|PROXY_COMMAND)|GIT_SSH|LESSOPEN|LESSCLOSE|PROMPT_COMMAND|FCEDIT|BASH_ENV)$/;

/** The command that a program takes from this environment variable, if it is one of those. */
export function envCommand(name, tok) {
  if (!ENV.test(name)) return null;
  return /^LESS/.test(name) ? cut(tok, /^\|{0,2}-?/.exec(tok.v)[0].length) : tok;
}

const GIT_SETTING = new RegExp(`^(?:${[
  "core\\.(?:editor|pager|sshcommand|fsmonitor|askpass|gitproxy|alternaterefscommand)", "sequence\\.editor", "interactive\\.difffilter", "diff\\.external",
  "web\\.browser", "uploadpack\\.packobjectshook", "gc\\.recentobjectshook", "sendemail\\..*(?:cmd|smtpserver)", "(?:alias|pager)\\..+",
  "gpg\\.(?:.+\\.)?(?:program|defaultkeycommand)", "credential\\.(?:.+\\.)?helper",
  "(?:diff|difftool|mergetool|browser|man|trailer|hook|merge|filter|submodule|remote)\\..+\\.(?:command|cmd|textconv|driver|clean|smudge|process|update|uploadpack|receivepack)",
].join("|")})$`, "i");

/** Settings that git also reads from one variable: GIT_CONFIG_PARAMETERS="'core.editor=vi' 'a.b'='c'". */
export function settingsList(tok) {
  return [...tok.v.matchAll(/'([^'=]+)(?:'=')?=?([^']*)'/g)].map((m) => settingCommand(m[1], { v: m[2], pat: m[2], quoted: true, dyn: false }));
}

/**
 * The command that git takes from a setting, if the setting may hold one. `as` turns each value the
 * word can have into the line git runs; a value still unknown ($X) stays as it is.
 */
export function settingCommand(key, tok) {
  if (!GIT_SETTING.test(key)) return null;
  const line = /^alias\./i.test(key)
    ? (v) => `git ${v}`
    : /\.helper$/i.test(key)
      ? (v) => (v.startsWith("/") ? v : `git credential-${v}`) // in a shell, whatever follows the name of the helper
      : /\.update$/i.test(key)
        ? () => "" // a way to update: merge, rebase
        : (v) => v;
  // git tells a helper what to do: get, store or erase
  const positional = /\.helper$/i.test(key) ? ["git", "get"].map((v) => ({ v, pat: v })) : undefined;
  return { ...tok, positional, as: (v) => (v.startsWith("!") ? v.slice(1) : /^[$`]/.test(v) ? v : line(v)) };
}

const pairOf = (t) => {
  const eq = t.v.indexOf("=");
  return eq > 0 ? settingCommand(t.v.slice(0, eq), cut(t, eq + 1)) : null;
};

const GIT_OPTIONS = {
  rebase: ["-x", "--exec"], difftool: ["-x", "--extcmd"], grep: ["-O", "--open-files-in-pager"], archive: ["--exec"], clone: ["-u", "--upload-pack"],
  fetch: ["--upload-pack"], pull: ["--upload-pack"], "ls-remote": ["--upload-pack", "--exec"], "fetch-pack": ["--upload-pack", "--exec"], push: ["--receive-pack", "--exec"], "send-pack": ["--receive-pack", "--exec"],
  "filter-branch": ["--setup", "--env-filter", "--tree-filter", "--index-filter", "--parent-filter", "--msg-filter", "--commit-filter", "--tag-name-filter"],
  "send-email": ["--to-cmd", "--cc-cmd", "--header-cmd", "--sendmail-cmd", "--smtp-server"],
};

/** Commands that git runs: `global` are the options before the subcommand, `rest` the words after it. */
export function gitCommands(global, sub, rest) {
  const nested = [...optionValues(global, ["-c"]), ...(sub === "clone" ? optionValues(rest, ["-c", "--config"]) : [])].map(pairOf);
  // --config-env core.editor=NAME: the command is whatever $NAME holds
  for (const t of optionValues(global, ["--config-env"])) {
    const [key, name] = t.v.split("=");
    if (/^\w+$/.test(name || "")) nested.push(settingCommand(key, { v: `$${name}`, pat: `$${name}`, quoted: false, dyn: true }));
  }
  nested.push(...optionValues(rest, GIT_OPTIONS[sub] || []));
  for (const t of rest) if (t.v.startsWith("ext::")) nested.push(cut(t, 5)); // a remote helper that runs its address
  const argv = [];
  if (sub === "config") {
    const valued = ["-f", "--file", "--blob", "--type", "--default", "--comment"];
    const words = rest.filter((t, i) => !t.v.startsWith("-") && !valued.includes(rest[i - 1]?.v));
    if (words[0]?.v === "set") words.shift();
    if (words[1]) nested.push(settingCommand(words[0].v, words[1]));
  }
  if (sub === "bisect" && rest[0]?.v === "run") argv.push(rest.slice(1));
  if (sub === "submodule") {
    const at = rest.findIndex((t) => t.v === "foreach");
    const from = at === -1 ? -1 : rest.findIndex((t, i) => i > at && !t.v.startsWith("-"));
    if (from !== -1) nested.push(joinToks(rest.slice(from)));
  }
  if (sub === "for-each-repo") argv.push([{ v: "git", pat: "git", quoted: false, dyn: false }, ...rest.filter((t, i) => i >= rest.findIndex((x, k) => !x.v.startsWith("-") && rest[k - 1]?.v !== "--config"))]);
  return { nested: nested.filter((t) => t?.v), argv: argv.filter((w) => w.length) };
}

// ------------------------------------------------------------------ other tools

const TAR = ["-I", "-F", "--use-compress-program", "--to-command", "--info-script", "--new-volume-script", "--rsh-command"];
const OPTIONS = {
  tar: TAR, bsdtar: TAR, gtar: TAR, rsync: ["-e", "--rsh"], scp: ["-S"], sftp: ["-S"], sort: ["--compress-program"], split: ["--filter"], rg: ["--pre"],
  man: ["-P", "--pager"], ack: ["--pager"], ag: ["--pager"], bat: ["--pager"], nodemon: ["-x", "--exec"], "nix-shell": ["--run", "--command"],
};
// Everything these are given with a space in it is a command line.
const LINES = new Set(["concurrently", "hyperfine", "tmux", "screen", "zellij", "nodemon", "watchexec", "entr", "cross-env-shell"]);
// Pagers and editors that run what follows a "!" in a start command: vim '+!cmd', vim -c '!cmd', less '+!cmd'.
const VI = new Set(["vi", "vim", "nvim", "view", "ex", "gvim", "less", "more"]);

/** Command lines among the arguments of a program that is not a shell. */
export function commandsIn(cmd, args) {
  const out = optionValues(args, OPTIONS[cmd] || []);
  if (LINES.has(cmd)) out.push(...args.filter(spaced));
  if (/^(?:npm|pnpm|yarn)$/.test(cmd) && args.some((t) => /^(?:exec|x|dlx)$/.test(t.v))) out.push(...args.filter(spaced));
  if (OPTIONS[cmd] === TAR) for (const t of optionValues(args, ["--checkpoint-action"])) if (/^exec=/.test(t.v)) out.push(cut(t, 5));
  if (/^(?:ssh|scp|sftp|autossh)$/.test(cmd)) {
    for (const t of optionValues(args, ["-o"])) {
      const m = /^(?:Proxy|Local|KnownHosts)Command[=\s]\s*/i.exec(t.v);
      if (m) out.push(cut(t, m[0].length));
    }
  }
  if (VI.has(cmd)) {
    for (const t of [...optionValues(args, ["-c", "--cmd"]), ...args.filter((x) => x.v.startsWith("+")).map((x) => cut(x, 1))]) {
      // :!cmd · :silent !cmd · :%!cmd · :r !cmd · :w !cmd
      const silent = /^[\s:]*sil(?:ent)?!?(?=\s)/.exec(t.v)?.[0].length ?? 0;
      const bang = t.v.indexOf("!", silent);
      if (bang !== -1 && /^(?:r|read|w|write|ter|terminal)?$/.test(t.v.slice(silent, bang).replace(/[\s:%.$\d,]/g, ""))) out.push(cut(t, bang + 1));
    }
  }
  if (cmd === "gh" && args[0]?.v === "alias" && args[1]?.v === "set") {
    const words = args.slice(2).filter((t) => !/^-/.test(t.v));
    const shell = args.some((t) => t.v === "-s" || t.v === "--shell");
    if (words[1]) out.push(words[1].v.startsWith("!") ? cut(words[1], 1) : shell ? words[1] : before("gh ", words[1]));
  }
  return out.filter((t) => t?.v);
}

// ------------------------------------------------------------------ inline code

const CALL = /\b(?:system2?|popen\w*|exec\w*|spawn\w*|run|call|check_call|check_output|getoutput|getstatusoutput|shell_exec|passthru|proc_open|capture\w*|Command)\s*(?:\(|(?=["'`]))|\bdo\s+shell\s+script\b|\$(?=`)/g;
const LITERAL = /(["'`])((?:\\[^]|(?!\1)[^\\])*)(?:\1|$)/g;
const MAX_SCANNED = 2_000_000;
const unquote = (s) => s.replace(/\\([^])/g, (m, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c));

/** Where the arguments of a call end: its closing parenthesis, or the end of the statement without one. */
function argumentsAt(code, from, paren) {
  let depth = paren ? 1 : 0;
  let quote = "";
  for (let i = from; i < code.length; i++) {
    const ch = code[i];
    if (ch === "\\") i++;
    else if (quote) quote = ch === quote ? "" : quote;
    else if (/["'`]/.test(ch)) quote = ch;
    else if (/[([{]/.test(ch)) depth++;
    else if (/[)\]}]/.test(ch) && --depth <= 0) return code.slice(from, i);
    else if (!paren && !depth && /[;\n]/.test(ch)) return code.slice(from, i);
  }
  return code.slice(from);
}

/**
 * Commands that inline code starts, as far as they are written out: os.system("…"), spawn("git", ["push"]),
 * `…`. Null when there is too much code to tell.
 */
export function commandsInCode(code, lang) {
  const text = String(code);
  const out = new Set();
  let scanned = 0;
  for (const m of text.matchAll(CALL)) {
    const given = argumentsAt(text, m.index + m[0].length, m[0].endsWith("("));
    if ((scanned += given.length) > MAX_SCANNED) return null;
    const parts = [...given.matchAll(LITERAL)].map((x) => unquote(x[2]));
    if (!parts.length) continue;
    const line = (list) => list.map((p) => (/[\s"']/.test(p) || !p ? JSON.stringify(p) : p)).join(" ");
    // one string for a shell; a program and its arguments (execvp repeats the program); pieces put together
    for (const c of [parts[0], line(parts), line(parts.slice(1)), parts.join("")]) out.add(c);
  }
  if (/^(?:rb|pl|php)$/.test(lang)) {
    for (const m of text.matchAll(/`((?:\\[^]|[^`\\])*)`/g)) out.add(unquote(m[1]));
    for (const m of text.matchAll(/(?:\bqx|%x)\s*(?:\(([^)]*)\)|\{([^}]*)\}|\[([^\]]*)\]|([^\w\s])(.*?)\4)/gs)) out.add(m[1] ?? m[2] ?? m[3] ?? m[5]);
  }
  // awk: print | "cmd" · "cmd" | getline
  if (lang === "awk") for (const m of text.matchAll(/\|&?\s*"((?:\\.|[^"\\])*)"|"((?:\\.|[^"\\])*)"\s*\|&?\s*getline/g)) out.add(unquote(m[1] ?? m[2]));
  return [...out].filter((c) => c.trim());
}
