// What a simple command does to files: which arguments it reads or writes, which inline scripts it
// runs and which nested commands it starts. Input is a segment analyzed by shell.mjs (words keep
// their symbolic patterns); paths are resolved and judged by policy.mjs.
//
// Path refs: { tok, recursive?, filter?, into?, uncertain? }. `tok` is a word ({ v, pat }).
//   recursive: "all" (every file below), "visible" (not hidden, not git-ignored: rg/ag defaults),
//              "nohidden" (not hidden), or undefined (the path itself).
//   into:      the destination is a directory receiving these sources (cp/mv/ln semantics).
import { WIN, isAbs } from "./paths.mjs";
import { UNKNOWN, replacePlaceholder } from "./shell.mjs";
import { commandsIn, gitCommands, joinToks } from "./indirect.mjs";

/** What precedes the path in a file URL (file:///C:/x names C:/x on Windows). */
export const FILE_URL = WIN ? /^file:\/\/(?:localhost)?(?:\/(?=[A-Za-z]:))?/i : /^file:\/\/(?:localhost)?/i;

const tokOf = (v) => ({ v, pat: v, quoted: true, dyn: false });

// ------------------------------------------------------------------ option specs

// args:  read | write | rw | first | pattern | program | sed | copy | move | link | mode | none
// v:     options taking a non-path value      r: value is a file read      w: value is a file written
// t:     target directory option (cp -t)      pattern: supplies the pattern (grep -e)
// pfile: pattern read from a file (grep -f)   rec: flags making it recursive   inplace: flags making file args writes
// "name:2" takes two values (the last is the path for r/w). `ci`: options are case-insensitive (PowerShell).
const GREP = { args: "pattern", v: ["-m", "-A", "-B", "-C", "-d", "-D", "--max-count", "--context", "--after-context", "--before-context", "--color", "--colour", "--label", "--binary-files", "--devices", "--directories", "--include", "--exclude", "--exclude-dir", "--group-separator"], r: ["--exclude-from"], pattern: ["-e", "--regexp"], pfile: ["-f", "--file"], rec: ["-r", "-R", "--recursive", "--dereference-recursive"] };
const RG = { args: "pattern", rec: true, v: ["-A", "-B", "-C", "-g", "--glob", "--iglob", "-t", "--type", "-T", "--type-not", "--type-add", "-m", "--max-count", "-j", "--threads", "-M", "--max-columns", "-r", "--replace", "-d", "--max-depth", "--sort", "--sortr", "--pre", "--pre-glob", "-E", "--encoding", "--color", "--colors", "--context-separator", "--field-match-separator", "--path-separator", "--max-filesize", "--engine", "--dfa-size-limit", "--regex-size-limit", "--hostname-bin", "--hyperlink-format", "--generate", "--type-clear"], r: ["--ignore-file"], pattern: ["-e", "--regexp"], pfile: ["-f", "--file"] };
const AG = { args: "pattern", rec: true, v: ["-A", "-B", "-C", "-G", "--file-search-regex", "--ignore", "--ignore-dir", "-m", "--max-count", "--depth", "-p", "--path-to-ignore", "--pager", "-W", "--width", "--color-line-number", "--color-match", "--color-path"] };
const AWK = { args: "program", lang: "awk", v: ["-F", "-v", "--field-separator", "--assign"], pfile: ["-f", "--file"] };
const JQ = { args: "program", v: ["--indent", "--arg:2", "--argjson:2", "-L"], r: ["--slurpfile:2", "--rawfile:2"], pfile: ["-f", "--from-file"] };
const EDITOR = { args: "rw" };

export const COMMANDS = {
  cat: { args: "read" }, tac: { args: "read" }, rev: { args: "read" }, less: { args: "read" }, more: { args: "read" }, view: { args: "read" }, pg: { args: "read" },
  nl: { args: "read", v: ["-b", "-d", "-f", "-h", "-i", "-l", "-n", "-s", "-v", "-w"] },
  head: { args: "read", v: ["-n", "-c", "--lines", "--bytes"] },
  tail: { args: "read", v: ["-n", "-c", "--lines", "--bytes", "-s", "--pid", "--sleep-interval"] },
  bat: { args: "read", v: ["-l", "--language", "-r", "--line-range", "--style", "--theme", "-H", "--highlight-line", "--tabs", "--wrap", "--terminal-width", "-m", "--map-syntax", "--file-name", "--color", "--decorations", "--paging", "--pager"] },
  strings: { args: "read", v: ["-n", "-t", "-e", "--bytes", "--radix", "--encoding"] },
  xxd: { args: "read", v: ["-c", "-g", "-l", "-s", "-o", "-n", "-cols", "-groupsize", "-len", "-seek"] },
  od: { args: "read", v: ["-A", "-j", "-N", "-t", "-w"] }, hexdump: { args: "read", v: ["-n", "-s", "-e"], r: ["-f"] }, hd: { args: "read", v: ["-n", "-s", "-e"] },
  base64: { args: "read", r: ["-i", "--input"], w: ["-o", "--output"], v: ["-b", "-w", "--wrap", "--break"] }, base32: { args: "read", v: ["-w", "--wrap"] },
  source: { args: "first" }, ".": { args: "first" },
  grep: GREP, egrep: GREP, fgrep: GREP, zgrep: GREP,
  rg: RG, ag: AG, ack: { args: "pattern", rec: true, v: ["-A", "-B", "-C", "-m", "--max-count", "--type", "--ignore-dir", "--ignore-file", "--match", "--output"] },
  awk: AWK, gawk: AWK, mawk: AWK, nawk: AWK,
  sed: { args: "sed", v: ["-l", "--line-length"], pattern: ["-e", "--expression"], pfile: ["-f", "--file"], inplace: ["-i", "--in-place", "-I"] },
  jq: JQ, gojq: JQ, jaq: JQ,
  yq: { args: "program", v: ["-o", "--output-format", "-p", "--input-format", "-I", "--indent", "--expression"], pfile: ["--from-file"], inplace: ["-i", "--inplace"] },
  sort: { args: "read", v: ["-k", "-t", "-S", "-T", "--key", "--field-separator", "--buffer-size", "--temporary-directory", "--parallel", "--batch-size", "--compress-program"], w: ["-o", "--output"], r: ["--files0-from"] },
  uniq: { args: "inout", v: ["-f", "-s", "-w", "--skip-fields", "--skip-chars", "--check-chars", "--group", "--all-repeated"] },
  wc: { args: "read", r: ["--files0-from"] }, cut: { args: "read", v: ["-b", "-c", "-d", "-f", "--delimiter", "--fields", "--bytes", "--characters", "--output-delimiter"] },
  tr: { args: "none" }, column: { args: "read", v: ["-s", "-c", "-t", "-o", "-N", "-R", "-H", "-W"] }, fold: { args: "read", v: ["-w", "--width"] }, fmt: { args: "read", v: ["-w", "-p", "-g"] },
  paste: { args: "read", v: ["-d", "--delimiters"] }, comm: { args: "read" }, join: { args: "read", v: ["-t", "-1", "-2", "-j", "-o", "-a", "-v", "-e"] },
  expand: { args: "read", v: ["-t", "--tabs"] }, unexpand: { args: "read", v: ["-t", "--tabs"] }, pr: { args: "read", v: ["-h", "-l", "-w", "-o", "-s", "-e", "-i", "-n", "-N"] },
  split: { args: "inout", v: ["-l", "-b", "-C", "-n", "-a", "--lines", "--bytes", "--number", "--suffix-length", "--additional-suffix", "--filter"] },
  csplit: { args: "read", v: ["-f", "-b", "-n", "--prefix", "--suffix-format", "--digits"] },
  iconv: { args: "read", v: ["-f", "-t", "--from-code", "--to-code"], w: ["-o", "--output"] },
  diff: { args: "read", v: ["-I", "-F", "-L", "--label", "-U", "-C", "--unified", "--context", "-x", "--exclude", "--ignore-matching-lines", "--show-function-line", "--line-format", "--old-line-format", "--new-line-format", "--unchanged-line-format", "-W", "--width", "--tabsize", "--horizon-lines", "-D", "--ifdef", "--from-file", "--to-file", "--color", "--palette"], r: ["-X", "--exclude-from"], rec: ["-r", "--recursive"] },
  cmp: { args: "read", v: ["-i", "-n", "--ignore-initial", "--bytes"] }, sdiff: { args: "read", v: ["-w", "-o"] }, diff3: { args: "read" },
  zcat: { args: "read" }, gzcat: { args: "read" }, bzcat: { args: "read" }, xzcat: { args: "read" }, zstdcat: { args: "read" }, zless: { args: "read" }, zmore: { args: "read" },
  gzip: { args: "rw", v: ["-S", "--suffix"] }, gunzip: { args: "rw", v: ["-S", "--suffix"] }, bzip2: { args: "rw" }, xz: { args: "rw" }, zstd: { args: "rw", w: ["-o"] },
  openssl: { args: "none", r: ["-in", "-key", "-inkey", "-CAfile", "-cert", "-certfile", "-signkey", "-config", "-kfile", "-prvkey", "-pubin", "-sigfile", "-verify", "-prverify"], w: ["-out", "-keyout"] },
  gpg: { args: "read", w: ["-o", "--output"], r: ["--passphrase-file", "--keyring", "--secret-keyring"], v: ["-r", "--recipient", "-u", "--local-user", "--default-key", "--passphrase", "--cipher-algo", "--digest-algo", "--compress-algo", "--trust-model", "--homedir", "--keyserver", "--pinentry-mode", "-z"] },
  age: { args: "read", w: ["-o", "--output"], r: ["-i", "--identity", "-R", "--recipients-file"], v: ["-r", "--recipient"] },
  sops: { args: "rw", v: ["--input-type", "--output-type", "--age", "--pgp", "--kms", "--gcp-kms", "--azure-kv", "--extract", "--set", "--config"], w: ["--output"] },
  xclip: { args: "read", v: ["-selection", "-sel", "-t", "-target"] }, pbcopy: { args: "none" }, "wl-copy": { args: "none" },
  file: { args: "none" }, stat: { args: "none" }, ls: { args: "none" }, du: { args: "none" }, md5sum: { args: "none" }, shasum: { args: "none" }, sha256sum: { args: "none" },
  // writers
  rm: { args: "write", rec: ["-r", "-R", "--recursive"] }, rmdir: { args: "write" }, unlink: { args: "write" }, srm: { args: "write", rec: ["-r", "-R"] },
  touch: { args: "write", v: ["-d", "-t", "--date"], r: ["-r", "--reference"] }, truncate: { args: "write", v: ["-s", "--size"], r: ["-r", "--reference"] },
  tee: { args: "write" }, mkdir: { args: "write", v: ["-m", "--mode"] }, mkfifo: { args: "write", v: ["-m"] },
  shred: { args: "write", v: ["-n", "-s", "--iterations", "--size"], r: ["--random-source"] },
  chmod: { args: "mode", rec: ["-R", "--recursive"], r: ["--reference"] }, chown: { args: "mode", rec: ["-R", "--recursive"], r: ["--reference"] }, chgrp: { args: "mode", rec: ["-R", "--recursive"], r: ["--reference"] },
  chattr: { args: "mode", rec: ["-R"] }, setfacl: { args: "write", v: ["-m", "-x", "--modify", "--remove"], r: ["-M", "-X"], rec: ["-R"] }, xattr: { args: "write", v: ["-w", "-d", "-p"] },
  cp: { args: "copy", v: ["-S", "--suffix", "--sparse", "--reflink", "--preserve", "--no-preserve"], t: ["-t", "--target-directory"], rec: ["-r", "-R", "-a", "--recursive", "--archive"] },
  mv: { args: "move", v: ["-S", "--suffix"], t: ["-t", "--target-directory"] },
  install: { args: "copy", v: ["-m", "--mode", "-o", "--owner", "-g", "--group", "-S", "--suffix"], t: ["-t", "--target-directory"] },
  ln: { args: "link", v: ["-S", "--suffix"], t: ["-t", "--target-directory"] }, link: { args: "link" },
  scp: { args: "copy", v: ["-P", "-o", "-c", "-l", "-S", "-J", "-D", "-X"], r: ["-i", "-F"], rec: ["-r"] },
  rsync: { args: "copy", v: ["-e", "--rsh", "--exclude", "--include", "--filter", "-f", "--chmod", "--chown", "--usermap", "--groupmap", "--bwlimit", "--timeout", "--port", "--max-size", "--min-size", "--partial-dir", "--temp-dir", "-T", "--compare-dest", "--copy-dest", "--link-dest", "--backup-dir", "--suffix", "--out-format", "--info", "--debug", "--rsync-path", "--iconv", "--protocol", "--checksum-choice", "--compress-choice", "--outbuf", "--modify-window", "--max-delete", "--block-size", "-B", "--sockopts", "--address", "--contimeout", "--stop-after", "--stop-at"], r: ["--exclude-from", "--include-from", "--files-from", "--password-file"], w: ["--log-file", "--write-batch", "--only-write-batch"], rec: ["-r", "-a", "--recursive", "--archive"] },
  dos2unix: { args: "write" }, unix2dos: { args: "write" },
  // editors and openers read and write what they open
  ed: EDITOR, ex: EDITOR, vi: EDITOR, vim: EDITOR, nvim: EDITOR, nano: EDITOR, pico: EDITOR, emacs: EDITOR, micro: EDITOR, hx: EDITOR, code: EDITOR, cursor: EDITOR, subl: EDITOR, open: { args: "read", v: ["-a", "-b"] }, "xdg-open": { args: "read" },
  // PowerShell cmdlets and aliases
  "get-content": { args: "read", ci: true, v: ["-encoding", "-totalcount", "-tail", "-head", "-first", "-last", "-delimiter", "-readcount", "-filter", "-include", "-exclude", "-stream"], r: ["-path", "-literalpath"] },
  gc: { alias: "get-content" }, type: { alias: "get-content" },
  "select-string": { args: "pattern", ci: true, v: ["-encoding", "-context", "-include", "-exclude"], pattern: ["-pattern"], r: ["-path", "-literalpath"] }, sls: { alias: "select-string" },
  "set-content": { args: "write", ci: true, v: ["-value", "-encoding", "-filter", "-include", "-exclude", "-stream"], w: ["-path", "-literalpath"] }, sc: { alias: "set-content" },
  "add-content": { args: "write", ci: true, v: ["-value", "-encoding", "-filter", "-include", "-exclude", "-stream"], w: ["-path", "-literalpath"] }, ac: { alias: "add-content" },
  "clear-content": { args: "write", ci: true, w: ["-path", "-literalpath"] }, clc: { alias: "clear-content" },
  "out-file": { args: "write", ci: true, v: ["-encoding", "-width", "-inputobject"], w: ["-filepath", "-literalpath"] },
  "new-item": { args: "write", ci: true, v: ["-itemtype", "-type", "-name", "-value"], w: ["-path"] }, ni: { alias: "new-item" },
  "remove-item": { args: "write", ci: true, v: ["-filter", "-include", "-exclude", "-stream"], w: ["-path", "-literalpath"], rec: ["-recurse", "-r"] }, ri: { alias: "remove-item" }, del: { alias: "remove-item" }, erase: { alias: "remove-item" }, rd: { alias: "remove-item" },
  "copy-item": { args: "copy", ci: true, v: ["-filter", "-include", "-exclude", "-tosession", "-fromsession"], r: ["-path", "-literalpath"], t: ["-destination"], rec: ["-recurse", "-r"] }, cpi: { alias: "copy-item" }, copy: { alias: "copy-item" },
  "move-item": { args: "move", ci: true, v: ["-filter", "-include", "-exclude"], r: ["-path", "-literalpath"], t: ["-destination"] }, mi: { alias: "move-item" }, move: { alias: "move-item" },
  "rename-item": { args: "move", ci: true, v: [], r: ["-path", "-literalpath"], w: ["-newname"] }, rni: { alias: "rename-item" }, ren: { alias: "rename-item" },
};
// Builtins and utilities that never open their operands (they print or test a name at most).
// Anything not in this table is an unknown program: protected files it is given are asked.
// Not here on purpose: date (-f), man (./page), tldr (--render), hostname/pkill/pgrep (-F).
for (const n of ["echo", "printf", "which", "whereis", "type", "realpath", "readlink", "dirname", "basename", "unset", "pwd", "sleep", "kill", "true", "false", ":", "exit", "return", "hash", "trap", "wait", "umask", "ulimit", "test", "[", "[[", "seq", "yes", "id", "whoami", "uname", "nproc", "jobs", "fg", "bg", "disown", "popd", "dirs", "shopt", "unalias", "let", "getopts", "help", "ps", "lsof"]) COMMANDS[n] ??= { args: "none" };

if (WIN) {
  COMMANDS.rmdir = { alias: "remove-item" };
  COMMANDS.more = { alias: "get-content" };
  COMMANDS.mklink = { args: "write" };
}
// cmd builtins take /switches; /s and /e recurse
const CMD_SWITCHES = new Set(["del", "erase", "rd", "rmdir", "copy", "move", "ren", "rename", "type", "more", "xcopy", "robocopy", "mklink", "findstr", "find"]);
const SWITCH = /^\/[a-z?]{1,4}(?::\S*)?$/i;

// Formatters/fixers rewrite the files they are given when one of these flags (or subcommands) is present.
const FIXERS = {
  prettier: ["--write", "-w"], eslint: ["--fix"], biome: ["--write", "--apply", "--apply-unsafe", "--fix", "format"], black: [true], isort: [true],
  ruff: ["--fix", "format"], autopep8: ["-i", "--in-place"], gofmt: ["-w"], goimports: ["-w"], rustfmt: [true], "clang-format": ["-i"],
  stylelint: ["--fix"], "markdownlint": ["--fix"], "markdownlint-cli2": ["--fix"], shfmt: ["-w", "--write"], swiftformat: [true], ktlint: ["-F", "--format"],
  "dart": ["format", "fix"], rubocop: ["-a", "-A", "--autocorrect", "--autocorrect-all"], "php-cs-fixer": ["fix"], standard: ["--fix"], oxlint: ["--fix"], deno: ["fmt"],
};

// Interpreters: options whose value is inline code.
export const INTERPRETERS = {
  node: { code: ["-e", "--eval", "-p", "--print"], lang: "js" }, nodejs: { code: ["-e", "--eval", "-p", "--print"], lang: "js" },
  deno: { code: ["eval"], sub: true, lang: "js" }, bun: { code: ["-e", "--eval", "-p", "--print"], lang: "js" },
  python: { code: ["-c"], lang: "py" }, python2: { code: ["-c"], lang: "py" }, python3: { code: ["-c"], lang: "py" }, pypy: { code: ["-c"], lang: "py" }, pypy3: { code: ["-c"], lang: "py" }, py: { code: ["-c"], lang: "py" },
  ruby: { code: ["-e"], lang: "rb" }, perl: { code: ["-e", "-E"], lang: "pl" }, php: { code: ["-r"], lang: "php" }, lua: { code: ["-e"], lang: "lua" }, luajit: { code: ["-e"], lang: "lua" },
  Rscript: { code: ["-e"], lang: "r" }, julia: { code: ["-e", "--eval"], lang: "jl" }, elixir: { code: ["-e", "--eval"], lang: "ex" }, groovy: { code: ["-e"], lang: "groovy" },
  osascript: { code: ["-e"], lang: "applescript" }, tclsh: { code: [], lang: "tcl" }, swift: { code: ["-e"], lang: "swift" },
  pwsh: { code: ["-command", "-c", "-encodedcommand", "-enc", "-e", "-ec"], ci: true, lang: "ps", shell: true }, powershell: { code: ["-command", "-c", "-encodedcommand", "-enc", "-e", "-ec"], ci: true, lang: "ps", shell: true },
};
// Interpreter versions (python3.12, node20) map to the base name.
export function interpreterOf(cmd) {
  if (INTERPRETERS[cmd]) return { name: cmd, ...INTERPRETERS[cmd] };
  const base = /^(python|pypy|ruby|perl|php|node|lua)[\d.]+$/.exec(cmd)?.[1];
  return base ? { name: base, ...INTERPRETERS[base === "python" ? "python3" : base] } : null;
}

export const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "mksh", "fish", "ash", "tcsh", "csh", "yash", "posh", "rbash"]);
// A script operand that is the standard input.
// Commands that run a shell string given with an option.
const SHELL_STRING = { su: ["-c", "--command"], sg: ["-c"], runuser: ["-c", "--command"], script: ["-c", "--command"], flock: ["-c", "--command"] };

const specCache = new Map();
function specOf(cmd) {
  let s = COMMANDS[cmd] ?? COMMANDS[cmd.toLowerCase()];
  if (s?.alias) s = COMMANDS[s.alias];
  if (!s) return null;
  if (!specCache.has(s)) {
    const roles = new Map();
    const add = (list, role) => {
      for (const raw of list || []) {
        const [name, n] = raw.split(":");
        roles.set(s.ci ? name.toLowerCase() : name, { role, arity: Number(n || 1) });
      }
    };
    add(s.v, "value");
    add(s.r, "read");
    add(s.w, "write");
    add(s.t, "target");
    add(s.pattern, "pattern");
    add(s.pfile, "pfile");
    specCache.set(s, { ...s, roles, recSet: new Set(Array.isArray(s.rec) ? s.rec.map((x) => (s.ci ? x.toLowerCase() : x)) : []), inplaceSet: new Set((s.inplace || []).map((x) => (s.ci ? x.toLowerCase() : x))) });
  }
  return specCache.get(s);
}

/**
 * Split arguments into options and operands using a spec.
 * Returns { plain: tok[], opts: [{ name, role, vals: tok[] }], flags: Set<string> }.
 */
export function scanArgs(args, spec = { roles: new Map() }) {
  const plain = [];
  const opts = [];
  const flags = new Set();
  const role = (n) => spec.roles?.get(spec.ci ? n.toLowerCase() : n);
  let ended = false;
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    const v = t.v;
    if (ended || t.dyn || !v.startsWith("-") || v === "-") {
      plain.push(t);
      continue;
    }
    if (v === "--") {
      ended = true;
      continue;
    }
    const take = (name, r, attached) => {
      const vals = [];
      if (attached != null) vals.push(attached);
      while (vals.length < r.arity && i + 1 < args.length) vals.push(args[++i]);
      opts.push({ name, role: r.role, vals });
    };
    const eq = v.indexOf("=");
    if (eq > 1) {
      const name = v.slice(0, eq);
      const r = role(name);
      if (r) {
        take(name, r, sliceTok(t, eq + 1));
        continue;
      }
      if (v.startsWith("--")) {
        flags.add(spec.ci ? name.toLowerCase() : name);
        continue;
      }
    }
    const whole = role(v);
    if (whole) {
      take(v, whole, null);
      continue;
    }
    if (v.startsWith("--") || spec.ci) {
      flags.add(spec.ci ? v.toLowerCase() : v);
      continue;
    }
    // short cluster: -rn, -n5, -ifoo (interpreters: -pe CODE takes the next word)
    let consumed = false;
    for (let j = 1; j < v.length; j++) {
      const name = "-" + v[j];
      const r = role(name);
      if (r) {
        const rest = v.slice(j + 1);
        const attach = rest && !(spec.noAttach && [...rest].every((ch) => /[a-zA-Z]/.test(ch)));
        take(name, r, attach ? sliceTok(t, j + 1) : null);
        consumed = true;
        break;
      }
      flags.add(name);
    }
    if (!consumed) flags.add(v);
  }
  return { plain, opts, flags };
}

function sliceTok(t, n) {
  const v = t.v.slice(n);
  // prefix chars are plain ASCII, so the symbolic pattern shares the prefix length
  let pat = t.pat.slice(n);
  if (v === "~" || v.startsWith("~/")) pat = "\uE009HOME\uE00A" + pat.slice(1);
  return { v, pat, quoted: t.quoted, dyn: t.dyn };
}

const optVals = (scan, roleName) => scan.opts.filter((o) => o.role === roleName).map((o) => o.vals[o.vals.length - 1]).filter(Boolean);
const has = (scan, names) => names.some((n) => scan.flags.has(n) || scan.opts.some((o) => o.name === n));
const unknownTok = (prefix = "") => ({ v: "<computed>", pat: prefix ? `${prefix}/${UNKNOWN}` : UNKNOWN, quoted: false, dyn: true });
const isRemote = (t) => /^[^/]*[^/\\]:/.test(t.v) && !/^[A-Za-z]:[\\/]/.test(t.v) && !t.v.startsWith("./");

// ------------------------------------------------------------------ effects

/**
 * `runs` in the result, one entry for each way: the command executes text it is handed, its standard input or, with `proc`, the
 * output of <(…). With `script`, it executes that word, which policy.mjs resolves: `-`, <(…), another
 * name of the standard input, or a file (a script file is not judged). { shell, lang, positional, script?, cron? }
 * @param a analyze() result of shell.mjs (kind "cmd")
 * @param seg the segment (for heredoc bodies)
 */
export function fileEffects(a, seg = { redirs: [] }) {
  const fx = { reads: [], writes: [], scripts: [], nested: [], nestedArgv: [], runs: [] };
  if (a.kind !== "cmd") return fx;
  const cmd = a.cmd;
  // xargs appends its input: what the pipe feeds it when known (policy.mjs), else anything
  let args = a.xargs ? [...a.args, ...(a.xargsInput?.length ? a.xargsInput : [unknownTok()])] : a.args;
  const stdin = seg.redirs.filter((r) => r.op === "heredoc" || r.op === "herestring").map((r) => (r.op === "heredoc" ? r.body : r.word?.v ?? ""));
  const R = (tok, extra) => tok && fx.reads.push({ tok, ...extra });
  const W = (tok, extra) => tok && fx.writes.push({ tok, ...extra });

  if (WIN && cmd === "cmd") {
    // cmd /c "type .env" (Git Bash: cmd //c …)
    const c = args.findIndex((t) => /^\/{1,2}[ckr]$/i.test(t.v));
    if (c !== -1) {
      const rest = args.slice(c + 1);
      fx.nested.push({ v: rest.map((t) => t.v).join(" "), pat: rest.map((t) => t.pat).join(" "), dyn: rest.some((t) => t.dyn) });
      return fx;
    }
  }
  if (WIN && (cmd === "start" || cmd === "start-process" || cmd === "saps")) {
    // start "title" /b cmd args · Start-Process cmd -ArgumentList "args"
    const rest = args.filter((t) => t.v && !SWITCH.test(t.v) && !/^-/.test(t.v)).map((t) => t.v);
    const switches = args.find((t) => /^\/{1,2}[ckr]$/i.test(t.v));
    const at = rest.findIndex((v) => /^cmd(?:\.exe)?$/i.test(v));
    if (switches && at !== -1) rest.splice(at + 1, 0, "/c");
    // the first word may be a window title: read the line with and without it
    fx.nested.push(tokOf(rest.join(" ")));
    if (cmd === "start" && rest.length > 1) fx.nested.push(tokOf(rest.slice(1).join(" ")));
    return fx;
  }
  if (WIN && CMD_SWITCHES.has(cmd) && args.some((t) => SWITCH.test(t.v))) {
    const recurse = args.some((t) => /^\/(?:s|e|mir)$/i.test(t.v));
    args = [...args.filter((t) => !SWITCH.test(t.v)), ...(recurse ? [tokOf("-recurse")] : [])];
  }
  if (WIN && ["robocopy", "xcopy", "findstr"].includes(cmd)) {
    const recurse = args.some((t) => t.v === "-recurse");
    const plain = args.filter((t) => t.v !== "-recurse");
    if (cmd !== "findstr") {
      // the contents of the source land directly in the destination, as with rsync src/ dest
      R(plain[0], { recursive: "all" });
      if (plain[0]) W(plain[1], { into: [{ ...plain[0], v: `${plain[0].v}/` }], intoForced: true, recursive: "all", rsync: true });
    } else for (const t of recurse ? [tokOf(".")] : plain.slice(1)) R(t, { recursive: recurse ? "all" : undefined });
    return fx;
  }

  // shells: -c script, stdin script, or a script file (read)
  if (SHELLS.has(cmd)) {
    // `-c` is a flag: the first operand is the script (bash -lc 'x', sh -ec 'x', zsh -c 'x')
    let c = false;
    let stdinScript = false;
    let at = args.length;
    for (let i = 0; i < args.length; i++) {
      const v = args[i].v;
      if (["-o", "+o", "-O", "+O"].includes(v)) i++;
      else if (v === "--rcfile" || v === "--init-file") {
        const file = args[++i];
        if (file) fx.runs.push({ shell: true, script: file });
        if (!file?.proc) R(file);
      } else if (v === "--" || v === "-") {
        at = i + 1;
        break;
      } else if (/^[-+][a-zA-Z]+$/.test(v) || /^--[\w-]+$/.test(v)) {
        if (/^-[a-zA-Z]*c/.test(v) || v === "--command") c = true;
        if (/^-[a-zA-Z]*s/.test(v)) stdinScript = true;
      } else {
        at = i;
        break;
      }
    }
    const ops = args.slice(at);
    // sh -c 'script' $0 $1 …   ·   sh -s $1 $2 … <<< 'script'
    if (c && a.xargs && at === a.args.length) fx.runs.push({ shell: true }); // xargs sh -c: the input is the script
    if (c && ops[0]) fx.nested.push({ ...ops[0], positional: ops.slice(1) });
    else if (c) return fx;
    else if (stdinScript || !ops[0]) {
      fx.runs.push({ shell: true, positional: [{ v: cmd, pat: cmd }, ...ops] });
      return fx;
    } else {
      fx.runs.push({ shell: true, positional: ops, script: ops[0] });
      if (ops[0].proc) return fx;
      R(ops[0]);
      fx.operands = ops.slice(1);
      fx.operandsOf = ops[0];
    }
    for (const body of stdin) fx.nested.push({ v: body, pat: body, positional: [{ v: cmd, pat: cmd }] });
    return fx;
  }
  if (cmd === "eval" || cmd === "iex" || cmd === "invoke-expression") {
    fx.nested.push({ v: args.map((t) => t.v).join(" "), pat: args.map((t) => t.pat).join(" "), dyn: args.some((t) => t.dyn) });
    return fx;
  }
  if (SHELL_STRING[cmd]) {
    const s = scanArgs(args, { roles: new Map(SHELL_STRING[cmd].map((n) => [n, { role: "code", arity: 1 }])) });
    const code = s.opts.find((o) => o.role === "code")?.vals[0];
    if (code) fx.nested.push(code);
    else if (cmd === "su" || cmd === "runuser") fx.runs.push({ shell: true });
    else {
      fx.operands = args;
      fx.unmodeled = true; // script FILE cmd args · flock FILE cmd args
    }
    return fx;
  }
  if (cmd === "source" || cmd === ".") {
    const words = args[0]?.v === "--" ? args.slice(1) : args;
    if (words[0]) fx.runs.push({ shell: true, positional: words, script: words[0] });
    if (words[0]?.proc) return fx;
  }
  if (cmd === "at" || cmd === "batch" || cmd === "crontab") {
    const s = scanArgs(args, { roles: new Map([["-f", { role: "read", arity: 1 }], ["-t", { role: "value", arity: 1 }], ["-q", { role: "value", arity: 1 }], ["-u", { role: "value", arity: 1 }]]) });
    const file = s.opts.find((o) => o.role === "read")?.vals[0] ?? (cmd === "crontab" && s.plain[0]?.v !== "-" ? s.plain[0] : null);
    fx.runs.push({ shell: true, cron: cmd === "crontab", script: file });
    if (!file?.proc) R(file);
    return fx;
  }
  // a runner given one quoted line passes it to a shell: watch 'cmd args', npx -c 'cmd args'
  if (a.prefixes.length && /\s/.test(a.words[0].v)) fx.nested.push(joinToks(a.words));
  fx.nested.push(...commandsIn(cmd, args));
  if (cmd === "parallel") {
    // GNU parallel: template ::: inputs (or stdin), {} placeholders
    const sep = args.findIndex((t) => t.v === ":::" || t.v === "::::");
    const s = scanArgs(sep === -1 ? args : args.slice(0, sep), { roles: new Map(["-j", "--jobs", "-S", "--sshlogin", "--joblog", "--results", "--tmpdir", "-a", "--arg-file", "--colsep", "-d", "--delimiter", "-I", "--timeout", "--retries", "--halt", "--delay", "--memfree", "--load", "-n", "--max-args", "-N"].map((n) => [n, { role: "value", arity: 1 }])) });
    const template = s.plain;
    const inputs = sep === -1 ? [unknownTok()] : args.slice(sep + 1).filter((t) => t.v !== ":::" && t.v !== "::::");
    // the command is a line for a shell; with none, each input is one
    if (!template.length && sep === -1) fx.runs.push({ shell: true });
    else if (!template.length) fx.nested.push(...inputs);
    else if (/\s/.test(template[0].v)) fx.nested.push(replacePlaceholder(joinToks(template), "{}"));
    if (template.length) {
      for (const input of inputs.length ? inputs : [unknownTok()]) {
        const words = template.some((t) => t.v.includes("{}")) ? template.map((t) => (t.v === "{}" ? input : replacePlaceholder(t, "{}"))) : [...template, input];
        fx.nestedArgv.push(words);
      }
    }
    return fx;
  }

  const interp = interpreterOf(cmd);
  if (interp?.lang === "ps" && !args.some((t) => /^-(?:e|ec|enc\w*|f|file)$/i.test(t.v))) {
    // -Command takes every remaining word; Windows PowerShell also runs its bare arguments
    let at = args.findIndex((t) => /^-c(?:o(?:m(?:m(?:a(?:nd?)?)?)?)?)?$/i.test(t.v)) + 1;
    if (!at) {
      while (at < args.length && args[at].v.startsWith("-")) at += /^-(?:nop|nol|noe|noni|mta|sta|login)/i.test(args[at].v) ? 1 : 2;
    }
    const rest = args.slice(at);
    if (rest.length) {
      const text = rest.map((t) => t.v).join(" ").replace(/^\s*(?:&\s*)?\{(.*?)\}?\s*$/s, "$1");
      fx.scripts.push({ lang: "ps", text, dyn: rest.some((t) => t.dyn), shell: true });
    }
    if (!rest.length || (rest.length === 1 && rest[0].v === "-")) fx.runs.push({ lang: "ps", shell: true });
    else for (const body of stdin) fx.scripts.push({ lang: "ps", text: body, shell: true });
    return fx;
  }
  if (interp) {
    const roles = new Map(interp.code.map((n) => [n, { role: "code", arity: 1 }]));
    if (interp.name === "perl") roles.set("-i", { role: "inplace", arity: 0 });
    // node/bun/deno load these into the environment of the code they run
    for (const n of ["--env-file", "--env-file-if-exists", "-r", "--require", "--import", "--loader", "--experimental-loader", "--preload"]) if (interp.lang === "js") roles.set(n, { role: "read", arity: 1 });
    const s = scanArgs(args, { roles, ci: interp.ci, noAttach: true });
    let codes = s.opts.filter((o) => o.role === "code").map((o) => ({ ...o.vals[0], encoded: /^-(?:encodedcommand|enc|e|ec)$/i.test(o.name) && interp.ci }));
    if (interp.sub && s.plain[0]?.v === "eval") codes = s.plain.slice(1, 2);
    // every word after the code is the code's argv (python -c CODE --file=.env), options included
    const codeAt = Math.max(-1, ...codes.map((c) => {
      const k = args.indexOf(c);
      return k !== -1 ? k : args.findIndex((t) => t.v.startsWith("-") && c?.v && t.v.endsWith(c.v));
    }), ...s.opts.filter((o) => o.role === "code").map((o) => args.indexOf(o.vals[0])));
    const codeArgs = codeAt === -1 ? [] : args.slice(codeAt + 1);
    for (const c of codes) {
      if (!c) continue;
      let text = c.v;
      if (c.encoded) {
        try {
          text = Buffer.from(text, "base64").toString("utf16le");
        } catch {
          /* keep as is */
        }
      }
      // arguments after the code reach it as sys.argv / process.argv / @ARGV
      fx.scripts.push({ lang: interp.lang, text, dyn: c.dyn, shell: interp.shell, args: codeArgs });
    }
    for (const o of s.opts) if (o.role === "read" && o.vals[0]) R(o.vals[0]);
    const script = /^(?:deno|bun)$/.test(interp.name) && s.plain[0]?.v === "run" ? s.plain[1] : s.plain[0];
    // python -mjson.tool names a module; what it is piped is data
    const module = interp.lang === "py" && args.some((t) => /^-[a-zA-Z]*m/.test(t.v));
    if (!codes.length && !module) fx.runs.push({ lang: interp.lang, shell: interp.shell, script });
    if (codes.length || module || (script && script.v !== "-")) for (const body of stdin) fx.scripts.push({ lang: interp.lang, text: body, shell: interp.shell });
    if (interp.name === "perl" && (s.opts.some((o) => o.role === "inplace") || [...s.flags].some((f) => /^-[a-zA-Z]*i/.test(f)))) {
      for (const t of s.plain) W(t);
    }
    // a script file is read (python .env reads it); later arguments belong to the script
    if (!codes.length && s.plain[0] && !interp.sub) {
      R(s.plain[0]);
      fx.operands = s.plain.slice(1);
      fx.operandsOf = s.plain[0];
    }
    return fx;
  }

  if (FIXERS[cmd]) {
    const triggers = FIXERS[cmd];
    const s = scanArgs(args);
    const on = triggers.includes(true) || triggers.some((t) => s.flags.has(t) || s.plain.some((p) => p.v === t));
    if (on) for (const t of s.plain) if (!triggers.includes(t.v)) W(t);
    return fx;
  }

  switch (cmd) {
    case "dd":
      for (const t of args) {
        if (t.v.startsWith("if=")) R(sliceTok(t, 3));
        if (t.v.startsWith("of=")) W(sliceTok(t, 3));
      }
      return fx;
    case "curl":
      return curlEffects(args, fx);
    case "wget":
      return wgetEffects(args, fx);
    case "tar":
    case "bsdtar":
    case "gtar":
      return tarEffects(args, fx);
    case "zip":
      return zipEffects(args, fx);
    case "unzip":
      return unzipEffects(args, fx);
    case "find":
    case "fd":
      return findEffects(cmd, args, fx);
    case "git":
      return gitEffects(args, fx, stdin);
    case "patch":
      return patchEffects(args, fx, seg, stdin);
    case "read":
    case "mapfile":
    case "readarray":
      return fx;
  }

  const spec = specOf(cmd);
  if (!spec) {
    fx.operands = args;
    fx.unmodeled = true;
    return fx;
  }
  const s = scanArgs(args, spec);
  for (const o of s.opts) {
    const last = o.vals[o.vals.length - 1];
    if (o.role === "read" || o.role === "pfile") R(last);
    if (o.role === "pfile" && spec.lang && last) fx.runs.push({ lang: spec.lang, script: last });
    else if (o.role === "write") W(last);
  }
  const recursive = spec.rec === true ? (cmd === "rg" || cmd === "ag" || cmd === "ack" ? "visible" : "all") : [...spec.recSet].some((f) => s.flags.has(f)) ? "all" : undefined;
  const ops = s.plain;
  switch (spec.args) {
    case "read":
      for (const t of ops) R(t, { recursive });
      break;
    case "write":
      for (const t of ops) W(t, { recursive });
      break;
    case "rw":
      for (const t of ops) {
        R(t);
        W(t);
      }
      break;
    case "inout":
      R(ops[0]);
      W(ops[1]);
      break;
    case "first":
      R(ops[0]);
      break;
    case "mode": {
      const files = has(s, ["--reference"]) ? ops : ops.slice(1);
      for (const t of files) W(t, { recursive });
      break;
    }
    case "pattern":
    case "program":
    case "sed": {
      const hasPattern = s.opts.some((o) => o.role === "pattern" || o.role === "pfile");
      const files = hasPattern ? ops : ops.slice(1);
      const program = hasPattern ? null : ops[0];
      if (spec.args === "program" && spec.lang && program) fx.scripts.push({ lang: spec.lang, text: program.v, dyn: program.dyn });
      if (spec.args === "sed") {
        const scripts = [...s.opts.filter((o) => o.role === "pattern").map((o) => o.vals[0]), program].filter(Boolean);
        for (const sc of scripts) {
          for (const ref of sedFiles(sc.v)) {
            if (ref.op === "exec") fx.nested.push(tokOf(ref.path));
            else if (ref.op === "exec-unknown") fx.unknownExec = "sed's `e` flag runs the edited text as a command";
            else (ref.op === "write" ? W : R)(tokOf(ref.path));
          }
        }
      }
      let filter;
      if (recursive) {
        const inc = s.opts.filter((o) => o.name === "--include").map((o) => o.vals[0]?.v);
        const exc = s.opts.filter((o) => o.name === "--exclude").map((o) => o.vals[0]?.v);
        const excDir = s.opts.filter((o) => o.name === "--exclude-dir").map((o) => o.vals[0]?.v);
        const globs = s.opts.filter((o) => o.name === "-g" || o.name === "--glob" || o.name === "--iglob").map((o) => o.vals[0]?.v);
        if (inc.length || exc.length || excDir.length || globs.length) filter = { include: inc.filter(Boolean), exclude: exc.filter(Boolean), excludeDir: excDir.filter(Boolean), rgGlobs: globs.filter(Boolean) };
      }
      let rec = recursive;
      if (rec === "visible") {
        if (has(s, ["--no-ignore", "--no-ignore-vcs", "-u", "-uu", "-uuu", "--unrestricted", "--skip-vcs-ignores"])) rec = "nohidden";
        if (has(s, ["--hidden", "-.", "-uu", "-uuu", "--all", "--search-binary"]) || [...s.flags].some((f) => /^-u{2,}$/.test(f))) rec = rec === "nohidden" ? "all" : "visible-hidden";
      }
      const targets = files.length ? files : rec ? [tokOf(".")] : [];
      for (const t of targets) R(t, { recursive: rec, filter });
      if (spec.inplaceSet.size && [...spec.inplaceSet].some((f) => s.flags.has(f) || [...s.flags].some((x) => x.startsWith(f) && f.length === 2))) for (const t of files) W(t);
      break;
    }
    case "copy":
    case "move":
    case "link": {
      const tgtOpt = optVals(s, "target")[0];
      const remoteOk = (t) => !(cmd === "scp" || cmd === "rsync") || !isRemote(t);
      const srcs = (tgtOpt ? ops : ops.slice(0, -1)).filter(remoteOk);
      const pathOpts = optVals(s, "read");
      if (spec.ci) srcs.unshift(...pathOpts.filter((t) => !fx.reads.includes(t)));
      const target = tgtOpt ?? (ops.length > 1 || spec.ci ? ops[ops.length - 1] : null);
      for (const t of srcs) {
        if (spec.args === "copy") R(t, { recursive });
        else if (spec.args === "move") {
          R(t, { recursive: "all" });
          W(t, { recursive: "all" });
        } else {
          // a link exposes its target for reading and writing
          R(t);
          W(t, { recursive: "probe" });
        }
      }
      if (target && remoteOk(target)) W(target, { into: srcs, intoForced: Boolean(tgtOpt) || srcs.length > 1, recursive: spec.args === "move" ? "all" : recursive, rsync: cmd === "rsync" });
      break;
    }
    default:
      break;
  }
  return fx;
}

function curlEffects(args, fx) {
  const spec = { roles: new Map(), ci: false };
  const role = (names, r) => names.forEach((n) => spec.roles.set(n, { role: r, arity: 1 }));
  role(["-o", "--output", "-c", "--cookie-jar", "-D", "--dump-header", "--trace", "--trace-ascii", "--stderr", "--libcurl", "--etag-save", "--hsts", "--alt-svc"], "write");
  role(["-T", "--upload-file", "-K", "--config", "--cacert", "--cert", "--key", "--netrc-file", "--proxy-cacert", "--proxy-cert", "--proxy-key", "--etag-compare", "--pinnedpubkey", "--crlfile"], "read");
  role(["-d", "--data", "--data-binary", "--data-ascii", "--json", "--data-urlencode", "-F", "--form", "--form-string", "-b", "--cookie", "-H", "--header", "--variable"], "data");
  role(["-X", "--request", "-u", "--user", "-A", "--user-agent", "-e", "--referer", "-x", "--proxy", "-m", "--max-time", "--connect-timeout", "-w", "--write-out", "--retry", "--resolve", "--connect-to", "-r", "--range", "-Y", "-y", "--limit-rate", "--max-filesize", "-E", "--output-dir", "--url", "--oauth2-bearer", "--aws-sigv4", "--interface", "--dns-servers", "--proto", "--proto-redir", "--tls-max", "--ciphers", "--proxy-user", "--noproxy", "--create-file-mode", "--expect100-timeout", "--keepalive-time", "--retry-delay", "--retry-max-time", "--speed-limit", "--speed-time", "-z", "--time-cond", "-Q", "--quote", "--mail-from", "--mail-rcpt", "--max-redirs", "--parallel-max", "--ftp-port", "-P", "--krb", "--sasl-authzid", "--service-name", "--unix-socket", "--abstract-unix-socket", "--happy-eyeballs-timeout-ms", "--local-port", "--request-target", "--socks5", "--socks5-hostname", "--socks4", "--socks4a", "--preproxy", "--engine", "--trace-config", "--ip-tos", "--vlan-priority"], "value");
  const s = scanArgs(args, spec);
  for (const o of s.opts) {
    const val = o.vals[0];
    if (!val) continue;
    if (o.role === "write") fx.writes.push({ tok: val });
    else if (o.role === "read") fx.reads.push({ tok: val });
    else if (o.role === "data") {
      // where curl reads a file: -d @f, -H @f, -F name=@f / name=<f, --data-urlencode [name]@f, --variable name@f, -b f
      let file = null;
      if (["-F", "--form"].includes(o.name)) file = /^[^=]*=[@<]([^;]+)/.exec(val.v)?.[1];
      else if (["--data-urlencode", "--variable"].includes(o.name)) file = /^([^=@]*)@(.+)$/.exec(val.v)?.[2];
      else if (["-b", "--cookie"].includes(o.name)) file = val.v.includes("=") ? null : val.v;
      else if (o.name !== "--form-string") file = val.v.startsWith("@") ? val.v.slice(1) : null;
      if (file && file !== "-") fx.reads.push({ tok: tailTok(val, file) });
    }
  }
  for (const o of s.opts) if (o.name === "--output-dir" && o.vals[0]) fx.writes.push({ tok: o.vals[0], recursive: "probe" });
  for (const t of s.plain) {
    const m = FILE_URL.exec(t.v);
    if (!m) continue;
    let v = t.v.slice(m[0].length);
    try {
      v = decodeURIComponent(v);
    } catch {
      /* keep */
    }
    fx.reads.push({ tok: { v, pat: t.pat.startsWith(m[0]) ? t.pat.slice(m[0].length) : v, quoted: t.quoted, dyn: t.dyn } });
  }
  return fx;
}

function wgetEffects(args, fx) {
  const spec = { roles: new Map() };
  const role = (names, r) => names.forEach((n) => spec.roles.set(n, { role: r, arity: 1 }));
  role(["-O", "--output-document", "-o", "--output-file", "-a", "--append-output", "--save-cookies", "--warc-file"], "write");
  role(["-i", "--input-file", "--post-file", "--body-file", "--certificate", "--private-key", "--ca-certificate", "--load-cookies", "--config", "-e", "--execute"], "read");
  role(["-P", "--directory-prefix"], "dir");
  role(["-U", "--user-agent", "--header", "--post-data", "--body-data", "--method", "--user", "--password", "--http-user", "--http-password", "-t", "--tries", "-T", "--timeout", "-l", "--level", "-A", "--accept", "-R", "--reject", "-D", "--domains", "--referer", "-w", "--wait", "-Q", "--quota", "--limit-rate", "--bind-address", "--cut-dirs", "--restrict-file-names", "--secure-protocol", "--progress"], "value");
  const s = scanArgs(args, spec);
  for (const o of s.opts) {
    const val = o.vals[0];
    if (!val) continue;
    if (o.role === "write" && val.v !== "-") fx.writes.push({ tok: val });
    else if (o.role === "read" && o.name !== "-e" && o.name !== "--execute") fx.reads.push({ tok: val });
    else if (o.role === "dir") fx.writes.push({ tok: val, recursive: "probe" });
  }
  return fx;
}

function tarEffects(args, fx) {
  let list = [...args];
  // old-style bundled first argument: tar czf out.tgz dir
  if (list[0] && !list[0].dyn && /^[A-Za-z]+$/.test(list[0].v) && /[cxtrua]/.test(list[0].v)) list = [{ ...list[0], v: "-" + list[0].v, pat: "-" + list[0].pat }, ...list.slice(1)];
  const spec = { roles: new Map() };
  const role = (names, r) => names.forEach((n) => spec.roles.set(n, { role: r, arity: 1 }));
  role(["-f", "--file"], "archive");
  role(["-C", "--directory"], "dir");
  role(["-T", "--files-from", "-X", "--exclude-from"], "read");
  role(["--exclude", "--include", "-b", "--blocking-factor", "--format", "-H", "--transform", "--xform", "-s", "--strip-components", "--owner", "--group", "--mode", "--mtime", "--use-compress-program", "-I", "--newer", "-N", "--newer-mtime", "--options", "--label", "-V"], "value");
  const s = scanArgs(list, spec);
  const flags = [...s.flags].join(" ");
  const mode = /--create|-[A-Za-z]*c/.test(flags) ? "c" : /--extract|--get|-[A-Za-z]*x/.test(flags) ? "x" : /--append|--update|-[A-Za-z]*[ru]/.test(flags) ? "c" : "t";
  const archive = s.opts.find((o) => o.role === "archive")?.vals[0];
  const dir = s.opts.filter((o) => o.role === "dir").map((o) => o.vals[0]).pop();
  for (const o of s.opts) if (o.role === "read" && o.vals[0]) fx.reads.push({ tok: o.vals[0] });
  if (mode === "c") {
    if (archive && archive.v !== "-") fx.writes.push({ tok: archive });
    for (const t of s.plain) fx.reads.push({ tok: dir ? joinTok(dir, t) : t, recursive: "all" });
  } else {
    if (archive && archive.v !== "-") fx.reads.push({ tok: archive });
    if (mode === "x") {
      if (s.plain.length) for (const t of s.plain) fx.writes.push({ tok: dir ? joinTok(dir, t) : t, recursive: "all" });
      else fx.writes.push({ tok: unknownTok(dir ? dir.pat : "."), uncertain: true });
    }
  }
  return fx;
}

function zipEffects(args, fx) {
  const spec = { roles: new Map() };
  ["-x", "-i", "-b", "-t", "-tt", "-n", "-P", "--password", "-Z", "-O", "--output-file", "-e", "-s", "-sp"].forEach((n) => spec.roles.set(n, { role: n === "-O" || n === "--output-file" ? "write" : "value", arity: 1 }));
  const s = scanArgs(args, spec);
  const rec = [...s.flags].some((f) => /^-[a-zA-Z]*r/.test(f) || f === "--recurse-paths") ? "all" : undefined;
  if (s.plain[0]) fx.writes.push({ tok: s.plain[0] });
  for (const t of s.plain.slice(1)) fx.reads.push({ tok: t, recursive: rec });
  for (const o of s.opts) if (o.role === "write" && o.vals[0]) fx.writes.push({ tok: o.vals[0] });
  return fx;
}

function unzipEffects(args, fx) {
  const spec = { roles: new Map([["-d", { role: "dir", arity: 1 }], ["-P", { role: "value", arity: 1 }], ["-x", { role: "value", arity: 1 }]]) };
  const s = scanArgs(args, spec);
  if (s.plain[0]) fx.reads.push({ tok: s.plain[0] });
  const listOnly = [...s.flags].some((f) => /^-[a-zA-Z]*[lptcvZz]/.test(f));
  if (!listOnly) {
    const dir = s.opts.find((o) => o.role === "dir")?.vals[0];
    const members = s.plain.slice(1);
    if (members.length && !members.some((m) => /[*?[]/.test(m.v))) for (const m of members) fx.writes.push({ tok: dir ? joinTok(dir, m) : m });
    else fx.writes.push({ tok: unknownTok(dir ? dir.pat : "."), uncertain: true });
  }
  return fx;
}

function findEffects(cmd, args, fx) {
  if (cmd === "fd") {
    // fd PATTERN [PATH...] -x/-X cmd
    const xi = args.findIndex((t) => ["-x", "--exec", "-X", "--exec-batch"].includes(t.v));
    const own = xi === -1 ? args : args.slice(0, xi);
    const s = scanArgs(own, { roles: new Map(["-e", "--extension", "-t", "--type", "-d", "--max-depth", "-E", "--exclude", "-S", "--size", "--changed-within", "--changed-before", "-o", "--owner", "--base-directory", "-j", "--threads", "--max-results", "--search-path", "-c", "--color"].map((n) => [n, { role: "value", arity: 1 }])) });
    const starts = s.plain.slice(1);
    if (xi !== -1) {
      const words = args.slice(xi + 1).filter((t) => t.v !== ";");
      const roots = starts.length ? starts : [tokOf(".")];
      for (const r of roots) fx.nestedArgv.push(substituteBraces(words, r, "{}", true));
    }
    return fx;
  }
  const starts = [];
  let i = 0;
  while (i < args.length && ["-H", "-L", "-P", "-E", "-X", "-s", "-x", "-d"].includes(args[i].v)) i++;
  if (args[i]?.v === "-f") i += 2;
  while (i < args.length && !/^[-(!),]/.test(args[i].v)) starts.push(args[i++]);
  const roots = starts.length ? starts : [tokOf(".")];
  const expr = args.slice(i);
  const names = [];
  let simple = true;
  for (let k = 0; k < expr.length; k++) {
    const v = expr[k].v;
    if (["-o", "-or", ",", "!", "-not", "("].includes(v)) simple = false;
    if ((v === "-name" || v === "-iname") && expr[k + 1]) names.push({ glob: expr[k + 1].v, ci: v === "-iname" });
    if (["-exec", "-execdir", "-ok", "-okdir"].includes(v)) {
      const words = [];
      k++;
      while (k < expr.length && expr[k].v !== ";" && expr[k].v !== "+") words.push(expr[k++]);
      for (const r of roots) fx.nestedArgv.push(substituteBraces(words, r, "{}", false, simple ? names : null));
      continue;
    }
    if (v === "-delete") for (const r of roots) fx.writes.push({ tok: unknownTok(r.pat), uncertain: true, names: simple ? names : null });
    if (["-fprint", "-fprint0", "-fls", "-fprintf"].includes(v) && expr[k + 1]) fx.writes.push({ tok: expr[k + 1] });
  }
  return fx;
}

/** Replace `{}` placeholders by "some path under root" (find -exec, fd -x). */
function substituteBraces(words, root, marker, fd, names) {
  const any = { ...unknownTok(root.pat), names };
  let used = false;
  const out = words.map((t) => {
    if (t.v === marker || (fd && /^\{[/.]*\}$/.test(t.v))) {
      used = true;
      return any;
    }
    if (t.v.includes(marker)) {
      used = true;
      return replacePlaceholder(t, marker);
    }
    return t;
  });
  if (fd && !used) out.push(any);
  return out;
}

function gitEffects(args, fx, stdin) {
  const glob = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path"];
  let i = 0;
  const dirs = [];
  while (i < args.length && args[i].v.startsWith("-")) {
    const v = args[i].v;
    if (v === "-C" && args[i + 1]) dirs.push(args[i + 1]);
    if (glob.includes(v)) i++;
    i++;
  }
  const base = dirs.length ? dirs.reduce((acc, d) => (acc ? joinTok(acc, d) : d), null) : null;
  const at = (t) => (base && !isAbs(t.v) ? joinTok(base, t) : t);
  const sub = args[i]?.v;
  const rest = args.slice(i + 1);
  const run = gitCommands(args.slice(0, i), sub, rest);
  fx.nested.push(...run.nested);
  fx.nestedArgv.push(...run.argv);
  const s = scanArgs(rest, { roles: new Map(["-m", "--message", "-F", "--file", "-s", "--source", "-b", "-B", "--conflict", "-p", "--pathspec-from-file", "-o", "--output"].map((n) => [n, { role: n === "-F" || n === "--file" || n === "--pathspec-from-file" ? "read" : n === "-o" || n === "--output" ? "write" : "value", arity: 1 }])) });
  for (const o of s.opts) {
    if (o.role === "read" && o.vals[0] && o.vals[0].v !== "-") fx.reads.push({ tok: at(o.vals[0]) });
    if (o.role === "write" && o.vals[0]) fx.writes.push({ tok: at(o.vals[0]) });
  }
  const dd = rest.findIndex((t) => t.v === "--");
  const afterDD = dd === -1 ? [] : rest.slice(dd + 1);
  const words = rest.filter((t) => t.dyn || !t.v.startsWith("-"));
  switch (sub) {
    case "checkout":
    case "restore":
      for (const t of dd !== -1 ? afterDD : sub === "restore" ? s.plain : []) fx.writes.push({ tok: at(t), recursive: "all", rootOk: true });
      break;
    case "rm":
    case "mv":
      for (const t of s.plain) fx.writes.push({ tok: at(t), recursive: "all" });
      break;
    case "show":
    case "cat-file":
      for (const t of s.plain) {
        const m = /^[^:\s]*:(.+)$/.exec(t.v);
        if (m) fx.reads.push({ tok: at(tailTok(t, m[1].replace(/^\.\//, ""))) });
      }
      break;
    case "diff":
      if (s.flags.has("--no-index")) {
        for (const t of s.plain) fx.reads.push({ tok: at(t) });
        break;
      }
    // falls through: a pathspec's contents are shown
    case "log":
    case "whatchanged":
    case "blame":
    case "annotate":
    case "difftool":
    case "add":
    case "stage":
    case "hash-object":
    case "archive":
    case "stash":
      // every word that is not an option may be a pathspec (option values included: a path that
      // does not exist is harmless, and per-subcommand option arities are not modeled)
      for (const t of dd !== -1 ? afterDD : words) fx.reads.push({ tok: at(t) });
      break;
    case "grep": {
      // the first operand is the pattern unless -e/-f gave it
      const given = rest.some((t) => /^(?:-[a-zA-Z]*[ef]|--regexp|--file)(?:=|$)/.test(t.v));
      for (const t of dd !== -1 ? afterDD : words.slice(given ? 0 : 1)) fx.reads.push({ tok: at(t) });
      break;
    }
    case "apply":
    case "am": {
      const patches = s.plain.length ? s.plain : [];
      const bodies = patches.length ? [] : stdin;
      fx.patchFiles = patches.map(at);
      fx.patchBodies = bodies;
      fx.patchBase = base;
      break;
    }
  }
  return fx;
}

function patchEffects(args, fx, seg, stdin) {
  const spec = { roles: new Map(["-i", "--input", "-o", "--output", "-d", "--directory", "-p", "--strip", "-B", "--prefix", "-z", "--suffix", "-D", "--ifdef", "-r", "--reject-file", "-F", "--fuzz", "-V", "--version-control"].map((n) => [n, { role: ["-i", "--input"].includes(n) ? "input" : ["-o", "--output", "-r", "--reject-file"].includes(n) ? "write" : ["-d", "--directory"].includes(n) ? "dir" : ["-p", "--strip"].includes(n) ? "strip" : "value", arity: 1 }])) };
  const s = scanArgs(args, spec);
  const strip = Number(s.opts.find((o) => o.role === "strip")?.vals[0]?.v ?? [...s.flags].map((f) => /^-p(\d+)$/.exec(f)?.[1]).find(Boolean) ?? NaN);
  const dir = s.opts.find((o) => o.role === "dir")?.vals[0] ?? null;
  for (const o of s.opts) if (o.role === "write" && o.vals[0] && o.vals[0].v !== "-") fx.writes.push({ tok: o.vals[0] });
  const input = s.opts.find((o) => o.role === "input")?.vals[0] ?? seg.redirs.find((r) => r.op === "<")?.word ?? s.plain[1] ?? null;
  if (s.plain[0]) fx.writes.push({ tok: dir ? joinTok(dir, s.plain[0]) : s.plain[0] });
  else {
    fx.patchFiles = input ? [input] : [];
    fx.patchBodies = input ? [] : stdin;
    fx.patchBase = dir;
    fx.patchStrip = Number.isNaN(strip) ? null : strip;
  }
  return fx;
}

/**
 * Files a sed script reads or writes (`w file`, `1r file`, `s/a/b/w file`) and commands it runs
 * (`e cmd`; `s///e` runs the pattern space, which cannot be known).
 */
export function sedFiles(script) {
  const out = [];
  const text = String(script);
  for (const m of text.matchAll(/(?:^|[;\n{}0-9$!]|\/[gpIiMme0-9]*)\s*([wWrR])\s+([^;\n}]+)/g)) {
    const p = m[2].trim();
    if (!p || p === "/dev/stdout" || p === "/dev/stderr") continue;
    out.push({ op: /[wW]/.test(m[1]) ? "write" : "read", path: p });
  }
  for (const m of text.matchAll(/(?:^|[;\n{}])\s*(?:[0-9$,]+\s*)?e\s+([^;\n}]+)/g)) out.push({ op: "exec", path: m[1].trim() });
  if (/(?:^|[;\n{}])\s*(?:[0-9$,/]+\s*)?s(.)(?:\\.|(?!\1).)*\1(?:\\.|(?!\1).)*\1[gpIiMm0-9]*e/.test(text)) out.push({ op: "exec-unknown", path: "" });
  return out;
}

/** Paths touched by a unified diff / git patch / Codex apply_patch body. */
export function patchPaths(patch, strip = null) {
  const out = [];
  for (const m of String(patch).matchAll(/^\*\*\*\s+(?:Add|Update|Delete)\s+File:\s*(.+?)\s*$|^\*\*\*\s+Move to:\s*(.+?)\s*$|^(?:\+\+\+|---)\s+(.+?)(?:\t.*)?\s*$|^rename (?:from|to) (.+?)\s*$|^diff --git a\/(.+?) b\/(.+?)\s*$/gm)) {
    for (let p of [m[1], m[2], m[3], m[4], m[5], m[6]]) {
      if (!p || p === "/dev/null") continue;
      if (m[3]) p = strip != null ? p.split("/").slice(strip).join("/") : p.replace(/^[ab]\//, "");
      if (p) out.push(p);
    }
  }
  return [...new Set(out)];
}

function tailTok(t, text) {
  const idx = t.v.lastIndexOf(text);
  if (idx >= 0 && t.pat.length === t.v.length) return { v: text, pat: t.pat.slice(idx), quoted: t.quoted, dyn: t.dyn };
  return { v: text, pat: t.dyn ? UNKNOWN : text, quoted: t.quoted, dyn: t.dyn };
}

function joinTok(dir, t) {
  if (isAbs(t.v)) return t;
  return { v: `${dir.v}/${t.v}`, pat: `${dir.pat}/${t.pat}`, quoted: dir.quoted || t.quoted, dyn: dir.dyn || t.dyn };
}
