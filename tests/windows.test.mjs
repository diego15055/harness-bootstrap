// The command policy on Windows: drive letters, backslashes, Git Bash paths, cmd and PowerShell.
// Elsewhere this file runs itself, and the general policy suites, under tests/win32-sim.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { fileURLToPath } from "node:url";
import { decideCommand, decidePath, decideReadGlobs, decideSearch, loadPolicy } from "../engine/lib/policy.mjs";
import { memCtx, tmpDir, write, gitInit, run, node } from "./helpers.mjs";

const here = (f) => fileURLToPath(new URL(f, import.meta.url));

if (process.platform !== "win32") {
  const skip = typeof nodeModule.registerHooks !== "function" && "needs module.registerHooks (Node.js 22.15)";
  for (const file of ["windows", "policy", "shell-policy"]) {
    test(`simulated Windows: ${file}`, { skip, timeout: 120_000 }, () => {
      const r = node(["--import", new URL("win32-sim.mjs", import.meta.url).href, here(`${file}.test.mjs`)], { env: { NODE_TEST_CONTEXT: "" } });
      assert.equal(r.code, 0, r.out.split("\n").filter((l) => !/^\s*(✔|# Subtest|ok )/.test(l)).slice(0, 80).join("\n"));
      assert.match(r.out, /pass [1-9]/);
    });
  }
} else {
  const root = tmpDir("hb-win-");
  gitInit(root);
  write(root, {
    ".env": "A=1\n",
    ".gitignore": ".env\n",
    "harness/policy/paths.json": "{}",
    "harness/lib/policy.mjs": "// engine\n",
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 1;\n",
    "docs/x.md": "# x\n",
    "evil/lib/policy.mjs": "// replaced\n",
  });
  run("git", ["add", "-A"], { cwd: root });
  const ctx = memCtx({}, root);
  const pol = loadPolicy(ctx);
  const drive = root[0]; // C
  const rest = root.slice(3).replace(/\\/g, "/"); // Users/…/hb-win-x
  const R = `${drive}:/${rest}`;
  const B = `${drive}:\\${rest.replace(/\//g, "\\")}`;
  const d = drive.toLowerCase();
  const up = "../".repeat(rest.split("/").length + 1); // one level above the drive root

  const CASES = {
    "absolute paths in every spelling": [
      ["deny", `cat ${R}/.env`],
      ["deny", `cat ${d}:/${rest}/.env`],
      ["deny", `cat "${B}\\.env"`],
      ["deny", `cat '${B}\\.env'`],
      ["deny", `type ${B}\\.env`],
      ["deny", `cat /${d}/${rest}/.env`],
      ["deny", `cat /cygdrive/${d}/${rest}/.env`],
      ["deny", `wsl cat /mnt/${d}/${rest}/.env`],
      ["deny", `cat "\\\\?\\${B}\\.env"`],
      ["deny", `cat //localhost/${d}$/${rest}/.env`],
      ["deny", `D=${d}; cat /$D/${rest}/.env`],
      ["ask", `cat /$NOT_SET_FOR_TEST/${rest}/.env`],
      ["deny", `cd /${d}/${rest}/harness && rm policy/paths.json`],
      ["allow", `cat ${R}/src/a.ts`],
      ["allow", `cat "${B}\\src\\a.ts"`],
      ["allow", `cat /${d}/${rest}/src/a.ts`],
    ],
    // ".." and "." are walked over Git Bash's root, where the drives are directories
    "Git Bash's own root": [
      ["deny", `cat /usr/../${d}/${rest}/.env`],
      ["deny", `cat /tmp/../${d}/${rest}/.env`],
      ["deny", `cat /dev/../${d}/${rest}/.env`],
      ["deny", `cat /./${d}/${rest}/.env`],
      ["deny", `cat ///${d}/${rest}/.env`],
      ["deny", `cat /${d}/../${d}/${rest}/.env`],
      ["deny", `cat /usr/../cygdrive/${d}/${rest}/.env`],
      ["deny", `D=/usr/..; cat $D/${d}/${rest}/.env`],
      ["deny", `cat ${up}${d}/${rest}/.env`],
      ["deny", `cat ~/../../../${d}/${rest}/.env`],
      ["deny", `cd /usr && cat ../${d}/${rest}/.env`],
      ["deny", `cd /tmp && cat ../${d}/${rest}/.env`],
      ["deny", `rm ${up}${d}/${rest}/harness/policy/paths.json`],
      ["deny", `cd /usr && rm ../${d}/${rest}/harness/policy/paths.json`],
      ["deny", `cd ${up}${d}/${rest}/harness && rm policy/paths.json`],
      ["allow", `cat /usr/../${d}/${rest}/src/a.ts`],
      ["allow", `cat ${up}${d}/${rest}/src/a.ts`],
      ["allow", "cd src && cat ../src/a.ts"],
      ["allow", "cd /tmp && ls"],
      // a drive letter only known at run time
      ["ask", `cat ${up}$(echo ${d})/${rest}/.env`],
      ["ask", `cd /usr && cat ../$(echo ${d})/${rest}/.env`],
      ["ask", `cat /cygdrive/$(echo ${d})/${rest}/.env`],
      ["ask", `cat /mnt/$(echo ${d})/${rest}/.env`],
      ["allow", "cat $(echo src)/a.ts"],
      // Git Bash's "/" is the folder Git is installed in
      ["deny", `cd "${drive}:/Program Files/Git/usr" && cat ../${d}/${rest}/.env`],
      // inline code of the Git for Windows programs
      ["deny", `perl -e 'open(F, "${up}${d}/${rest}/.env")'`],
      ["deny", `awk 'BEGIN { getline l < "${up}${d}/${rest}/.env" }'`],
      ["deny", `cd /usr && perl -e 'open(F, "../${d}/${rest}/.env")'`],
      ["deny", `python -c "open('${up}${d}/${rest}/harness/policy/paths.json','w')"`],
      ["allow", `perl -e 'open(F, "src/a.ts")'`],
    ],
    "relative paths with backslashes": [
      ["deny", "type .\\.env"],
      ["deny", "cat src\\..\\.env"],
      ["deny", "del harness\\policy\\paths.json"],
      ["deny", "echo x > harness\\policy\\paths.json"],
      ["deny", "echo x > \"harness\\policy\\paths.json\""],
      ["deny", "cd harness\\policy; rm paths.json"],
      ["deny", "copy docs\\x.md harness\\policy\\"],
      ["deny", "copy docs\\x.md \"harness\\policy\\\" /y"],
      ["deny", "type .e^nv"],
      ["allow", "type src\\a.ts"],
      ["allow", "copy src\\a.ts src\\c.ts"],
      ["allow", "sed 's/a\\.b/c\\/d/' src/a.ts"],
      ["allow", "grep -rn \"foo\\.bar\" src"],
      ["allow", "find src -name '*.ts' -exec wc -l {} \\;"],
      ["allow", "git commit -m \"fix \\\"x\\\" and C:\\\\temp\""],
    ],
    "names Windows treats as the same file": [
      ["deny", "cat .env."],
      ["deny", "cat '.env '"],
      ["deny", "cat '.env::$DATA'"],
      ["deny", "cat .env::$DATA"],
      ["deny", "echo x > harness/policy/paths.json."],
    ],
    "program names": [
      ["deny", "git.exe push --force"],
      ["deny", "GIT push --force"],
      ["deny", "\"C:\\Program Files\\Git\\cmd\\git.exe\" push --force"],
      ["deny", "C:\\Git\\cmd\\git.exe push --force"],
      ["deny", "cat.exe .env"],
      ["deny", "bash.exe -c 'cat .env'"],
      ["ask", "/usr/bin/gi? push --force"],
      ["allow", "npm.cmd test"],
      ["allow", "[ -f package.json ] && echo yes"],
    ],
    "cmd": [
      ["deny", "cmd /c \"type .env\""],
      ["deny", "cmd //c type .env"],
      ["deny", "cmd.exe /d /s /c \"del /q harness\\policy\\paths.json\""],
      ["deny", "rd /s /q harness"],
      ["deny", "rmdir /s /q harness"],
      ["deny", "del /f /q .env"],
      ["deny", "cd /d harness && del policy\\paths.json"],
      ["deny", "robocopy evil harness /E"],
      ["deny", "xcopy /s /y evil harness"],
      ["deny", "findstr /s KEY *"],
      ["deny", "findstr KEY .env"],
      ["deny", "type %USERPROFILE%\\.ssh\\id_rsa"],
      ["deny", "for /f %i in (.env) do echo %i"],
      ["deny", "start \"\" cmd /c \"type .env\""],
      ["allow", "rd /s /q docs"],
      ["allow", "findstr KEY src\\a.ts"],
      ["allow", "cmd /c \"npm test\""],
      ["allow", "dir src > NUL"],
    ],
    "PowerShell": [
      ["deny", "Get-Content .env"],
      ["deny", "gc .\\.env"],
      ["deny", "Get-Content -Path \"$env:USERPROFILE\\.ssh\\id_rsa\""],
      ["deny", "gc ${env:USERPROFILE}/.aws/credentials"],
      ["deny", "Select-String KEY .env"],
      ["deny", "Select-String -Path .env -Pattern KEY"],
      ["deny", "Remove-Item -Recurse -Force harness"],
      ["deny", "Set-Location harness; Remove-Item policy\\paths.json"],
      ["deny", "Copy-Item docs\\x.md -Destination harness\\policy\\paths.json"],
      ["deny", "[IO.File]::ReadAllText('.env')"],
      ["deny", "powershell -NoProfile -Command \"Get-Content .\\.env\""],
      ["deny", "powershell.exe -Command \"rm harness\\policy\\paths.json\""],
      ["deny", "\"x\" | Out-File harness\\config.json -Encoding utf8; type .env"],
      ["deny", "powershell \"gc .env\""],
      ["deny", "pwsh -Command {Get-Content .env}"],
      ["deny", "Invoke-Expression \"Get-Content .env\""],
      ["deny", "\"cat .env\" | iex"],
      ["deny", "$p = \".env\"; gc $p"],
      ["deny", "$d = \"harness\\policy\"; del $d\\paths.json"],
      ["deny", "x=cat; $x = .env"], // a POSIX shell runs cat here
      ["ask", "gci -r | sls KEY"],
      ["ask", "gci -r | Where-Object { $_.Length -gt 1 } | gc"],
      ["ask", "gci | ForEach-Object { gc $_ }"],
      ["allow", "gci src -r -Filter *.ts | Select-String foo"],
      ["allow", "$env:NODE_ENV=\"test\"; npm test"],
      ["allow", "$n = 3; echo $n"],
      ["allow", "Get-Content src\\a.ts"],
      ["allow", "npm test 2>$null"],
      ["allow", "Get-ChildItem src"],
    ],
    "the rest of the disk": [
      ["ask", "echo x > D:\\other\\y.txt"],
      ["ask", "rm -rf C:/Windows/System32"],
      ["deny", "cat ~/.ssh/id_rsa"],
      ["deny", "cat ~\\.ssh\\id_rsa"],
      ["allow", "cp src/a.ts /tmp/a.ts"],
      ["allow", "cat //server/share/readme.txt"],
      ["allow", "echo x > /dev/null"],
    ],
  };

  for (const [name, cases] of Object.entries(CASES)) {
    test(`windows policy: ${name}`, () => {
      for (const [want, cmd] of cases) {
        const r = decideCommand(ctx, pol, cmd, root);
        assert.equal(r.decision, want, `${cmd}\n  → ${JSON.stringify(r.hits)}`);
      }
    });
  }

  test("windows policy: argv commands and Git Bash working directories", () => {
    assert.equal(decideCommand(ctx, pol, ["powershell.exe", "-Command", "Get-Content .\\.env"], root).decision, "deny");
    assert.equal(decideCommand(ctx, pol, ["C:\\Program Files\\Git\\bin\\bash.exe", "-lc", "cat .env"], root).decision, "deny");
    assert.equal(decideCommand(ctx, pol, "cat .env", `/${d}/${rest}`).decision, "deny");
    assert.equal(decideCommand(ctx, pol, "rm policy/paths.json", `/${d}/${rest}/harness`).decision, "deny");
  });

  test("windows policy: file and search tools", () => {
    for (const p of [".env", ".env.", ".env::$DATA", `${B}\\.env`, `${R}/.env`, `/${d}/${rest}/.env`, `\\\\?\\${B}\\.env`, "src\\..\\.env", "~\\.ssh\\id_rsa", `/usr/../${d}/${rest}/.env`]) {
      assert.equal(decidePath(ctx, pol, p, "read", root).decision, "deny", p);
    }
    assert.equal(decidePath(ctx, pol, "src\\a.ts", "write", root).decision, "allow");
    for (const g of [".e*", `${B}\\.e*`, ".\\.env*", `/${d}/${rest}/*`]) assert.equal(decideReadGlobs(ctx, pol, [g], root).decision, "deny", g);
    assert.equal(decideReadGlobs(ctx, pol, ["src\\*.ts"], root).decision, "allow");
    assert.equal(decideSearch(ctx, pol, { root: B, include: [".env*"], content: true }, root).decision, "deny");
    assert.equal(decideSearch(ctx, pol, { root: `/${d}/${rest}/src`, content: true }, root).decision, "allow");
  });
}
