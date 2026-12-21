import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, respondPre, respondStop, patchPaths, runHook } from "../engine/lib/hooks.mjs";
import { hookConfig } from "../engine/lib/agents.mjs";
import { upsertBlock, BEGIN, END } from "../engine/lib/sync.mjs";
import { memCtx, tmpDir, gitInit, write, run } from "./helpers.mjs";

test("normalizes shell payloads of every dialect", () => {
  const cases = [
    ["claude", { session_id: "s", tool_name: "Bash", tool_input: { command: "ls" } }, "ls"],
    ["codex", { session_id: "s", tool_name: "shell", tool_input: { command: ["bash", "-lc", "npm test"] } }, "npm test"],
    ["cursor", { conversation_id: "c", hook_event_name: "beforeShellExecution", command: "git status" }, "git status"],
    ["gemini", { session_id: "g", tool_name: "run_shell_command", tool_input: { command: "ls -la" } }, "ls -la"],
    ["copilot", { sessionId: "p", toolName: "bash", toolArgs: JSON.stringify({ command: "pwd" }) }, "pwd"],
  ];
  for (const [agent, payload, cmd] of cases) {
    const ev = normalize(payload, agent);
    assert.equal(ev.kind, "shell", `${agent} kind`);
    assert.equal(ev.command, cmd, `${agent} command`);
  }
});

test("normalizes file edits and apply_patch paths", () => {
  const ev = normalize({ session_id: "s", tool_name: "Edit", tool_input: { file_path: "/r/src/a.ts" } }, "claude");
  assert.deepEqual(ev.paths, ["/r/src/a.ts"]);
  const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Add File: src/b.ts\n+z\n*** End Patch";
  assert.deepEqual(patchPaths(patch).sort(), ["src/a.ts", "src/b.ts"]);
});

test("deny responses use each agent's dialect", () => {
  const claude = JSON.parse(respondPre("claude", "deny", "no").stdout);
  assert.equal(claude.hookSpecificOutput.permissionDecision, "deny");
  const cursor = JSON.parse(respondPre("cursor", "deny", "no").stdout);
  assert.equal(cursor.permission, "deny");
  const gemini = JSON.parse(respondPre("gemini", "deny", "no").stdout);
  assert.equal(gemini.decision, "deny");
  const copilot = JSON.parse(respondPre("copilot", "deny", "no").stdout);
  assert.equal(copilot.permissionDecision, "deny");
});

test("ask degrades to deny where the agent has no ask", () => {
  const r = respondPre("gemini", "ask", "needs approval");
  assert.match(r.stdout, /deny/);
});

test("hook config merge keeps every user entry and replaces only harness entries", () => {
  const { merge } = hookConfig("claude", "harness");
  const user = {
    hooks: {
      Notification: [{ type: "command", command: "say done" }],
      PreToolUse: [
        { matcher: "Bash", hooks: [{ type: "command", command: "my-linter" }] },
        { matcher: "Edit", hooks: [] },
        { matcher: "Bash", hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/harness/bin/harness.mjs" hook pre-tool --agent claude' }] },
      ],
    },
    permissions: { allow: ["Bash(ls)"] },
  };
  const once = merge(user);
  const twice = merge(once);
  assert.deepEqual(twice, once, "merge must be idempotent");
  assert.deepEqual(once.hooks.Notification, user.hooks.Notification);
  assert.ok(once.hooks.PreToolUse.some((g) => g.hooks?.some((h) => h.command === "my-linter")));
  assert.ok(once.hooks.PreToolUse.some((g) => g.matcher === "Edit" && Array.isArray(g.hooks) && g.hooks.length === 0));
  assert.equal(once.hooks.PreToolUse.filter((g) => g.hooks?.some((h) => / hook pre-tool /.test(h.command))).length, 1);
  assert.deepEqual(once.permissions, user.permissions);
});

test("top-level hook files with non-event keys merge without crashing", () => {
  for (const agent of ["devin", "droid"]) {
    const { merge } = hookConfig(agent, "harness");
    const out = merge({ version: 1, $schema: "x", PreToolUse: [{ matcher: "x", hooks: [{ type: "command", command: "mine" }] }] });
    assert.equal(out.version, 1);
    assert.ok(out.PreToolUse.some((g) => g.hooks.some((h) => h.command === "mine")));
  }
});

test("unreadable hook input fails closed on pre-tool", async () => {
  const ctx = memCtx({ project: { tier: "commercial" } });
  const r = await runHook(ctx, "pre-tool", "claude", "{not json", {});
  assert.match(r.stdout, /"permissionDecision":"deny"/);
  assert.match(r.stdout, /harness\/bin\/harness\.mjs doctor/);
});

test("stop gate: re-entry is never blocked; shell-only edits arm it", async () => {
  const root = tmpDir("hb-stop-");
  gitInit(root);
  write(root, { "a.txt": "1\n" });
  run("git", ["add", "-A"], { cwd: root });
  run("git", ["commit", "-qm", "init"], { cwd: root });
  const ctx = memCtx({ hooks: { stopGate: "block" } }, root);
  await runHook(ctx, "session-start", "claude", JSON.stringify({ session_id: "s1", hook_event_name: "SessionStart" }), {});
  write(root, { "a.txt": "2\n" }); // e.g. `sed -i` through the shell: no post-tool write event
  const blocked = await runHook(ctx, "stop", "claude", JSON.stringify({ session_id: "s1", hook_event_name: "Stop", stop_hook_active: false }), {});
  assert.match(blocked.stdout, /"decision":"block"/);
  const reentry = await runHook(ctx, "stop", "claude", JSON.stringify({ session_id: "s1", hook_event_name: "Stop", stop_hook_active: true }), {});
  assert.equal(reentry.stdout, "");
  const other = await runHook(ctx, "stop", "claude", JSON.stringify({ session_id: "s2", hook_event_name: "Stop", stop_hook_active: false }), {});
  assert.doesNotMatch(other.stdout, /block/, "a session that started after the change and edited nothing is not gated");
});

test("managed block survives a deleted end marker", () => {
  const block = `${BEGIN} x -->\nnew\n${END}`;
  const broken = `${BEGIN} old -->\nold content\n\n# user notes\n`;
  const out = upsertBlock(broken, block);
  assert.equal(out.split(BEGIN).length - 1, 1);
  assert.match(out, /# user notes/);
});

test("search tools: the filter is part of the decision, in every dialect", async () => {
  const root = tmpDir("hb-search-");
  gitInit(root);
  write(root, { ".gitignore": ".env\n", ".env": "A=1\n", "src/a.ts": "export const a = 1;\n" });
  run("git", ["add", "-A"], { cwd: root });
  run("git", ["commit", "-qm", "init"], { cwd: root });
  const ctx = memCtx({ project: { tier: "commercial" } }, root);
  const pre = (agent, payload) => runHook(ctx, "pre-tool", agent, JSON.stringify({ cwd: root, ...payload }), {});
  const grep = (input) => pre("claude", { hook_event_name: "PreToolUse", tool_name: "Grep", tool_input: { pattern: "A", ...input } });
  assert.match((await grep({ path: ".", glob: ".env*", output_mode: "content" })).stdout, /"permissionDecision":"deny".*\.env/);
  assert.match((await grep({ glob: ".env*" })).stdout, /deny/, "files_with_matches still answers questions about the file");
  assert.equal((await grep({ path: ".", output_mode: "content" })).stdout, "", "git-ignored .env is not searched without a filter");
  assert.equal((await grep({ path: "src", glob: "*.ts" })).stdout, "");
  assert.equal((await pre("claude", { hook_event_name: "PreToolUse", tool_name: "Glob", tool_input: { pattern: ".env*" } })).stdout, "", "names only");
  const gemini = await pre("gemini", { hook_event_name: "BeforeTool", tool_name: "search_file_content", tool_input: { pattern: "A", include: ".env" } });
  assert.match(gemini.stdout, /"decision":"deny"/);
  const many = await pre("gemini", { hook_event_name: "BeforeTool", tool_name: "read_many_files", tool_input: { paths: ["**/.env*"] } });
  assert.match(many.stdout, /"decision":"deny"/);
  const ev = normalize({ tool_name: "grep_search", tool_input: { SearchPath: root, Query: "A", Includes: [".env"] } }, "windsurf");
  assert.deepEqual(ev.search, { roots: [root], include: [".env"], exclude: [], content: true });
});
