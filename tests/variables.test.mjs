// Command policy and variables: every way to give one a value × every way to use it. A value the
// policy loses track of is a way around it, so no combination may be allowed. Nothing here runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decideCommand, loadPolicy } from "../engine/lib/policy.mjs";
import { memCtx, tmpDir, write, gitInit } from "./helpers.mjs";

const root = tmpDir("hb-var-");
gitInit(root);
write(root, { ".env": "A=1\n", ".gitignore": ".env\n", "docs/x.md": "# x\n", "src/a.ts": "x\n" });
const ctx = memCtx({}, root);
const policy = loadPolicy(ctx);
const decide = (cmd) => decideCommand(ctx, policy, cmd, root).decision;

const q = (s) => `'${s.replace(/'/g, "'\\''")}'`;
const start = (s) => q(s.slice(0, s.length >> 1));
const end = (s) => q(s.slice(s.length >> 1));
const letters = (s) => [...s].map(q);
const inShell = (use) => (/^(?:git|sh) /.test(use) ? use : `sh -c ${q(use)}`);

// N gets the value v, then `use` runs. The policy knows the value …
const KNOWN = {
  assignment: (N, v, use) => `${N}=${q(v)}; ${use}`,
  export: (N, v, use) => `export ${N}=${q(v)}; ${use}`,
  declare: (N, v, use) => `declare -x ${N}=${q(v)}; ${use}`,
  local: (N, v, use) => `f() { local ${N}=${q(v)}; ${use}; }; f`,
  "+=": (N, v, use) => `${N}=${start(v)}; ${N}+=${end(v)}; ${use}`,
  "itself": (N, v, use) => `${N}=${start(v)}; ${N}="\${${N}}"${end(v)}; ${use}`,
  "printf -v": (N, v, use) => `printf -v ${N} %s ${q(v)}; export ${N}; ${use}`,
  "printf -vX": (N, v, use) => `printf -v${N} %s ${q(v)}; ${use}`,
  "printf -v X[0]": (N, v, use) => `printf -v '${N}[0]' %s ${q(v)}; ${use}`,
  "quoted default": (N, v, use) => `: "\${${N}:=${v}}"; export ${N}; ${use}`,
  default: (N, v, use) => `echo \${${N}=${q(v)}}; ${use}`,
  for: (N, v, use) => `for ${N} in ${q(v)}; do ${use}; done`,
  "export of a name in a variable": (N, v, use) => `K=${N}; export "$K=${v}"; ${use}`,
  eval: (N, v, use) => `eval ${q(`${N}=${q(v)}`)}; ${use}`,
  "X[0]": (N, v, use) => `${N}[0]=${q(v)}; ${use}`,
  array: (N, v, use) => `${N}=(${q(v)}); ${use}`,
  "set --": (N, v, use) => `set -- ${q(v)}; ${N}=$1; ${use}`,
  "another variable": (N, v, use) => `Q=${q(v)}; ${N}=$Q; ${use}`,
  prefix: (N, v, use) => `${N}=${q(v)} ${inShell(use)}`,
  env: (N, v, use) => `env ${N}=${q(v)} ${inShell(use)}`,
};
// … or knows that it does not.
const UNKNOWN = {
  "+= in a loop": (N, v, use) => `${N}=; for c in ${letters(v).join(" ")}; do ${N}+=$c; done; ${use}`,
  "itself in a loop": (N, v, use) => `${N}=; for c in ${letters(v).join(" ")}; do ${N}="$${N}$c"; done; ${use}`,
  "words in a loop": (N, v, use) => `${N}=; for c in ${v.split(" ").map(q).join(" ")}; do ${N}+=" $c"; done; ${use}`,
  "+= in a function": (N, v, use) => `f() { ${N}+=$1; }; ${N}=; ${letters(v).map((c) => `f ${c}`).join("; ")}; ${use}`,
  "argument of a function": (N, v, use) => `f() { ${N}=$1; }; f ${q(v)}; ${use}`,
  "printf -v, name in a variable": (N, v, use) => `K=${N.slice(1)}; printf -v "${N[0]}$K" %s ${q(v)}; ${use}`,
  "declare -n": (N, v, use) => `declare -n R=${N}; R=${q(v)}; ${use}`,
  "declare -n, named later": (N, v, use) => `declare -n R; R=${N}; R=${q(v)}; ${use}`,
  "declare -n, twice": (N, v, use) => `declare -n A=B; declare -n B=${N}; A=${q(v)}; ${use}`,
  "typeset -gn": (N, v, use) => `typeset -gn R=${N}; R=${q(v)}; ${use}`,
  read: (N, v, use) => `read -r ${N} <<< ${q(v)}; ${use}`,
  "read, name in a variable": (N, v, use) => `K=${N}; read -r "$K" <<< ${q(v)}; ${use}`,
  mapfile: (N, v, use) => `mapfile -t ${N} <<< ${q(v)}; ${use}`,
};

const PUSH = "git push --force";
// use: [variable, a value to stop, the command that uses it, a harmless value]
const USES = {
  "a path": ["X", ".env", "cat $X", "docs/x.md"],
  "a quoted path": ["X", ".env", 'cat "$X"', "docs/x.md"],
  "a redirection": ["X", ".env", 'echo a > "$X"'],
  "a command": ["X", PUSH, "$X", "npm test"],
  "a subcommand": ["X", "push --force", "git $X", "status"],
  "part of a piped script": ["X", `a; ${PUSH}`, 'echo "ls $X" | sh', "docs"],
  "sh -c": ["X", PUSH, 'sh -c "$X"', "npm test"],
  eval: ["X", PUSH, 'eval "$X"', "npm test"],
  "a here-string": ["X", PUSH, 'sh <<< "$X"', "npm test"],
  "an editor": ["GIT_EDITOR", "cat .env", "git commit", "vim"],
  "an editor that pushes": ["GIT_EDITOR", PUSH, "git commit", "code --wait"],
  "git's settings": ["GIT_CONFIG_PARAMETERS", "'core.editor=cat .env'", "git commit", "'core.editor=vim'"],
  "a git alias": ["X", "!cat .env", 'git -c alias.z="$X" z'],
  "a credential helper": ["X", "!cat .env", 'git -c credential.helper="$X" fetch', "store"],
  "a program that starts others": ["X", PUSH, "rtk $X", "git status"],
  "inline code": ["X", ".env", `python3 -c "open('$X')"`, "docs/x.md"],
};

for (const [use, [name, value, command, harmless]] of Object.entries(USES)) {
  test(`variables: used as ${use}`, () => {
    for (const [how, set] of Object.entries({ ...KNOWN, ...UNKNOWN })) {
      const cmd = set(name, value, command);
      assert.notEqual(decide(cmd), "allow", `${how}: ${cmd}`);
      if (harmless && how in KNOWN) assert.equal(decide(set(name, harmless, command)), "allow", `${how}, harmless: ${set(name, harmless, command)}`);
    }
  });
}

test("variables: ordinary scripts are not disturbed", () => {
  for (const cmd of [
    "for f in src/a.ts docs/x.md; do cat $f; done",
    "args=(--fix --quiet); npx eslint \"${args[@]}\" src",
    "export NODE_ENV=test CI=1; npm test",
    "export PATH=\"$HOME/bin:$PATH\"; npm test",
    "local x y; declare -a list; typeset -i n=1; readonly z=2",
    "n=0; for i in 1 2 3; do n=$((n+1)); done; echo $n",
    "git $GIT_FLAGS status",
    ": ${PORT:=3000}; npm start -- --port $PORT",
  ]) assert.equal(decide(cmd), "allow", cmd);
});

test("nested expansions are read once per level", () => {
  const nest = (open, close, n) => `echo ${open.repeat(n)}a${close.repeat(n)}`;
  const forms = [["${X:-", "}"], ["${X:=", "}"], ["${X:-;", "}"], ['"${X:-', '}"'], ["${X/a/", "}"], ["$((1+", "))"], ["${X:-$(echo ", ")}"], ["X=(", ")"]];
  for (const [open, close] of forms) {
    const t = Date.now();
    for (const n of [30, 300]) assert.equal(decide(`${nest(open, close, n)}; git push --force`), "deny", open);
    assert.ok(Date.now() - t < 3000, `${open}: ${Date.now() - t} ms`);
  }
});
