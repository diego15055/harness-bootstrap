// Agent hook dispatcher: one neutral core, per-agent input/output dialects (see agents.mjs).
import path from "node:path";
import { AGENTS, detectHost } from "./agents.mjs";
import { loadPolicy, decideCommand, decidePath, decideMcp, decideSearch, decideReadGlobs, unwrapShell, canonical } from "./policy.mjs";
import { patchPaths } from "./effects.mjs";
import { normalizePath } from "./glob.mjs";
import { absolute } from "./paths.mjs";
import { renderStatus, sessionState, readLastVerify, pruneSessions } from "./state.mjs";
import { treeFingerprint, isGitRepo, git } from "./util.mjs";
import { lookStatus, noteReads } from "./look.mjs";

const SHELL_TOOLS = /^(bash|sh|shell|powershell|pwsh|run_shell_command|run_command|run_in_terminal|exec|exec_command|execute|execute_bash|execute_command|terminal|local_shell|command)$/i;
const READ_TOOLS = /^(read|read_file|read_many_files|view|view_file|open_file|cat|notebookread|get_file|readfile)$/i;
const SEARCH_TOOLS = /^(grep|glob|ls|list|list_dir|list_directory|search|search_file_content|find|file_search|codebase_search|grep_search|find_by_name|semantic_search)$/i;
// search tools that return contents or match information (lines, counts, "file matches")
const CONTENT_SEARCH = /^(grep|search|search_file_content|codebase_search|grep_search|semantic_search)$/i;
const ROOT_KEYS = ["path", "Path", "directory", "dir_path", "dirPath", "SearchPath", "searchPath", "SearchDirectory", "DirectoryPath", "cwd"];
const INCLUDE_KEYS = ["glob", "include", "includes", "Includes", "includePattern", "include_pattern", "file_pattern", "filePattern", "files", "FilePattern"];
const EXCLUDE_KEYS = ["exclude", "excludes", "Excludes", "excludePattern", "exclude_pattern"];
const WRITE_TOOLS = /^(write|edit|multiedit|write_file|edit_file|replace|create|create_file|str_replace_editor|str_replace_based_edit_tool|str_replace|apply_patch|applypatch|notebookedit|delete|delete_file|insert|patch|write_to_file|replace_file_content|multi_edit)$/i;

const CMD_KEYS = ["command", "CommandLine", "commandLine", "cmd", "script"];
const PATH_KEYS = ["file_path", "filePath", "path", "Path", "notebook_path", "TargetFile", "target_file", "AbsolutePath", "absolute_path", "file", "filename", "uri"];

function parseMaybeJson(v) {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/** Paths touched by a Codex/Droid apply_patch body (or a unified diff). */
export { patchPaths };

const strings = (v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

/** Normalize any agent payload into { tool, kind, command, paths, sessionId, cwd, stopActive, raw }. */
export function normalize(payload, agent) {
  const p = payload || {};
  let toolName = p.tool_name ?? p.toolName ?? p.toolCall?.name ?? p.tool ?? "";
  let input = p.tool_input ?? p.toolInput ?? parseMaybeJson(p.toolArgs) ?? p.toolCall?.args ?? p.input ?? {};
  if (typeof input !== "object" || input === null) input = { value: input };
  // Cursor beforeShellExecution / afterFileEdit carry fields at the top level
  if (!toolName && typeof p.command === "string") {
    toolName = "shell";
    input = { command: p.command };
  }
  if (!toolName && typeof p.file_path === "string") {
    toolName = "edit";
    input = { file_path: p.file_path };
  }
  const name = String(toolName).replace(/^functions\./, "");
  let command = null;
  for (const k of CMD_KEYS) {
    if (typeof input[k] === "string") {
      command = input[k];
      break;
    }
    if (Array.isArray(input[k]) && input[k].every((x) => typeof x === "string")) {
      // argv form (Codex: ["bash","-lc","…"]) → the inner script, or a quoted command line
      command = unwrapShell(input[k]) ?? input[k].map((w) => (/[\s"'`;&|]/.test(w) ? JSON.stringify(w) : w)).join(" ");
      break;
    }
  }
  const paths = [];
  for (const k of PATH_KEYS) if (typeof input[k] === "string" && input[k]) paths.push(input[k]);
  if (Array.isArray(input.paths)) paths.push(...input.paths.filter((x) => typeof x === "string"));
  if (Array.isArray(input.edits)) for (const e of input.edits) if (typeof e?.file_path === "string") paths.push(e.file_path);
  let kind = "other";
  if (/^mcp(__|_|:)/i.test(name)) kind = "mcp";
  else if (/^(apply_patch|applypatch)$/i.test(name)) {
    kind = "write";
    paths.push(...patchPaths(command || input.patch || input.input || ""));
    command = null;
  } else if (SHELL_TOOLS.test(name)) kind = "shell";
  else if (READ_TOOLS.test(name)) kind = "read";
  else if (SEARCH_TOOLS.test(name)) kind = "search";
  else if (WRITE_TOOLS.test(name)) kind = "write";
  else if (command) kind = "shell";
  else if (paths.length) kind = /read|view|get|list|search|find/i.test(name) ? "read" : "write";
  let search = null;
  if (kind === "search" || (kind === "read" && INCLUDE_KEYS.some((k) => input[k] != null))) {
    // the root is a path; the filter decides which files the search reads
    const roots = ROOT_KEYS.flatMap((k) => strings(input[k]));
    if (Array.isArray(input.target_directories)) roots.push(...strings(input.target_directories));
    search = {
      roots: kind === "search" ? roots : [],
      include: INCLUDE_KEYS.flatMap((k) => strings(input[k])),
      exclude: EXCLUDE_KEYS.flatMap((k) => strings(input[k])),
      content: kind === "read" || CONTENT_SEARCH.test(name),
    };
    if (kind === "search") {
      paths.length = 0;
      paths.push(...roots);
    }
  }
  const cwd = p.cwd || (Array.isArray(p.workspace_roots) ? p.workspace_roots[0] : null) || p.workspaceRoot || (Array.isArray(p.workspacePaths) ? p.workspacePaths[0] : null) || null;
  const sessionId = p.session_id ?? p.sessionId ?? p.conversation_id ?? p.conversationId ?? p.rootConversationId ?? "default";
  const stopActive = Boolean(p.stop_hook_active || p.continuationActive || (typeof p.loop_count === "number" && p.loop_count > 0));
  return { agent, tool: name, kind, command, paths, search, cwd, sessionId: String(sessionId), stopActive, raw: p };
}

// ------------------------------------------------------------------ responses per dialect

function dialectOf(agent) {
  return AGENTS[agent]?.hooks?.dialect || "claude";
}

/** Pre-tool decision → { stdout, exitCode } */
export function respondPre(agent, decision, reason, event = "pre-tool", raw = {}) {
  const d = dialectOf(agent);
  const ask = AGENTS[agent]?.hooks?.ask;
  let dec = decision;
  // fail closed where "ask" is not enforced natively
  if (dec === "ask" && (ask === false || (ask === "shell" && !("command" in raw && !raw.tool_name)))) {
    dec = "deny";
    reason = `${reason} — This action needs the user's approval and this agent cannot prompt for it: stop and ask the user to run or approve it.`;
  }
  if (dec === "allow") return { stdout: "", exitCode: 0 };
  const text = `[harness] ${reason}`;
  switch (d) {
    case "claude":
    case "codex":
    case "kiro":
    case "droid":
      return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: dec, permissionDecisionReason: text } }), exitCode: 0 };
    case "devin":
      return { stdout: JSON.stringify({ decision: "block", reason: text }), exitCode: 0 };
    case "gemini":
      return { stdout: JSON.stringify({ decision: "deny", reason: text }), exitCode: 0 };
    case "antigravity":
      return { stdout: JSON.stringify({ decision: dec, reason: text }), exitCode: 0 };
    case "cursor":
      return { stdout: JSON.stringify({ permission: dec, user_message: text, agent_message: text }), exitCode: 0 };
    case "copilot":
      return { stdout: JSON.stringify({ permissionDecision: dec, permissionDecisionReason: text }), exitCode: 0 };
    default:
      return { stdout: "", stderr: text, exitCode: 2 };
  }
}

/** Feedback after a tool ran. `block` = the model must act on it. */
export function respondPost(agent, text, { block = false } = {}) {
  if (!text) return { stdout: "", exitCode: 0 };
  switch (dialectOf(agent)) {
    case "claude":
    case "codex":
    case "devin":
    case "kiro":
      return {
        stdout: JSON.stringify(block ? { decision: "block", reason: text } : { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }),
        exitCode: 0,
      };
    case "droid":
      return { stdout: JSON.stringify({ decision: "block", reason: text }), exitCode: 0 };
    case "gemini":
      return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "AfterTool", additionalContext: text } }), exitCode: 0 };
    case "cursor":
      return { stdout: JSON.stringify({ additional_context: text }), exitCode: 0 };
    case "copilot":
      return { stdout: JSON.stringify({ additionalContext: text }), exitCode: 0 };
    case "antigravity":
      return { stdout: "", exitCode: 0 }; // no append channel on PostToolUse
    default:
      return { stdout: text, exitCode: 0 };
  }
}

export function respondSession(agent, text) {
  switch (dialectOf(agent)) {
    case "claude":
    case "codex":
    case "devin":
    case "droid":
      return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }), exitCode: 0 };
    case "gemini":
      return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }), exitCode: 0 };
    case "antigravity":
      return { stdout: JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: text } }] }), exitCode: 0 };
    case "cursor":
      return { stdout: JSON.stringify({ additional_context: text }), exitCode: 0 };
    case "copilot":
      return { stdout: JSON.stringify({ additionalContext: text }), exitCode: 0 };
    default:
      return { stdout: text, exitCode: 0 };
  }
}

export function respondStop(agent, reason, { block }) {
  if (!reason) return { stdout: "", exitCode: 0 };
  const text = `[harness] ${reason}`;
  if (!block) {
    const d = dialectOf(agent);
    if (d === "claude" || d === "codex") return { stdout: JSON.stringify({ systemMessage: text }), exitCode: 0 };
    return { stdout: "", stderr: text, exitCode: 0 };
  }
  switch (dialectOf(agent)) {
    case "gemini":
      return { stdout: JSON.stringify({ decision: "deny", reason: text }), exitCode: 0 };
    case "antigravity":
      return { stdout: JSON.stringify({ decision: "continue", reason: text }), exitCode: 0 };
    case "cursor":
      return { stdout: JSON.stringify({ followup_message: text }), exitCode: 0 };
    default:
      return { stdout: JSON.stringify({ decision: "block", reason: text }), exitCode: 0 };
  }
}

// ------------------------------------------------------------------ handlers

function toRel(ctx, p, cwd) {
  const abs = absolute(p, cwd || ctx.root);
  for (const [a, root] of [[abs, ctx.root], [canonical(abs), canonical(ctx.root)]]) {
    const r = path.relative(root, a);
    if (!r.startsWith("..") && !path.isAbsolute(r)) return normalizePath(r);
  }
  return null;
}

export function handlePreTool(ctx, ev) {
  const policy = loadPolicy(ctx);
  const cwd = ev.cwd || ctx.root;
  const deny = [];
  const ask = [];
  const take = (r, label) => {
    if (r.decision === "deny") deny.push(`${label}: ${r.reason}`);
    else if (r.decision === "ask") ask.push(`${label}: ${r.reason}`);
  };
  if (ev.kind === "shell" && ev.command) {
    const r = decideCommand(ctx, policy, ev.command, cwd);
    for (const h of r.hits) (h.decision === "deny" ? deny : ask).push(`${h.id}: ${h.reason}`);
  } else if (ev.kind === "mcp") {
    take(decideMcp(policy, ev.tool), ev.tool);
  } else if (ev.kind === "search") {
    const roots = ev.search?.roots?.length ? ev.search.roots : ["."];
    for (const root of roots) take(decideSearch(ctx, policy, { root, include: ev.search?.include, exclude: ev.search?.exclude, content: ev.search?.content }, cwd), `${ev.tool} ${root}`);
  } else if (ev.kind === "read") {
    for (const p of ev.paths) {
      // read_many_files and friends accept globs: every match is read
      if (/[*?[{]/.test(p)) take(decideReadGlobs(ctx, policy, [p], cwd), `read ${p}`);
      else take(decidePath(ctx, policy, p, "read", cwd), `read ${p}`);
    }
    if (ev.search?.include?.length) take(decideReadGlobs(ctx, policy, ev.search.include, cwd), `read ${ev.search.include.join(", ")}`);
  } else if (ev.kind === "write") {
    for (const p of ev.paths) take(decidePath(ctx, policy, p, "write", cwd), `write ${p}`);
  }
  if (deny.length) return { decision: "deny", reason: deny.join(" | ") };
  if (ask.length) return { decision: "ask", reason: ask.join(" | ") };
  return { decision: "allow", reason: "" };
}

/**
 * After a tool ran: run guards on edited files (new findings only) and inject the rules of
 * newly touched scopes once per session (when this agent has no native scoped rules).
 */
export async function handlePostTool(ctx, ev, deps) {
  const st = sessionState(ctx, ev.sessionId);
  const rels = ev.paths.map((p) => toRel(ctx, p, ev.cwd)).filter(Boolean);
  const parts = [];
  let block = false;
  if (ev.kind === "read") noteReads(ctx, ev.agent, ev.paths.map((p) => path.resolve(ev.cwd || ctx.root, p)));
  if (ev.kind === "write" && rels.length) {
    st.data.edited = true;
    if (ctx.config.hooks?.postEditGuards !== false) {
      const res = await deps.guardFiles(rels);
      const errs = res.filter((f) => f.status === "new" && f.severity === "error");
      const warns = res.filter((f) => f.status === "new" && f.severity === "warning");
      if (errs.length || warns.length) {
        block = errs.length > 0;
        parts.push(
          `Harness guards found ${errs.length} error(s) and ${warns.length} warning(s) in what you just wrote. Fix before continuing:`,
          ...[...errs, ...warns].slice(0, 12).map((f) => `- ${f.severity.toUpperCase()} ${f.file}:${f.line} [${f.guard}] ${f.message}${f.fix ? ` → ${f.fix}` : ""}`),
        );
      }
    }
  }
  const native = ctx.config.agents?.scopedRules !== false && AGENTS[ev.agent]?.scopedRules;
  if (ctx.config.hooks?.injectRules !== false && !native && rels.length && (ev.kind === "read" || ev.kind === "write")) {
    const fresh = deps.rulesFor(rels).filter((r) => !st.data.injected.includes(r.id) && !r.scope.includes("@all"));
    if (fresh.length) {
      st.data.injected.push(...fresh.map((r) => r.id));
      parts.push(deps.renderRules(rels, fresh));
    }
  }
  st.save();
  return { text: parts.join("\n"), block };
}

export function handleSessionStart(ctx, ev = {}) {
  pruneSessions(ctx);
  // remember the tree at session start so the stop gate also sees edits made through shell commands
  if (ev.sessionId && isGitRepo(ctx.root)) {
    const st = sessionState(ctx, ev.sessionId);
    if (!st.data.startTree) {
      st.data.startTree = treeFingerprint(ctx.root);
      st.save();
    }
  }
  return renderStatus(ctx).text;
}

export function handleStop(ctx, ev) {
  const mode = ctx.config.hooks?.stopGate || "warn";
  if (mode === "off" || ev.stopActive) return null;
  if (!isGitRepo(ctx.root)) return null;
  const st = sessionState(ctx, ev.sessionId);
  const dirty = (git(ctx.root, ["status", "--porcelain"]) || "").trim();
  if (!dirty) return null;
  const tree = treeFingerprint(ctx.root);
  // gate only sessions that changed files: write tools (post-tool), or any change since session start
  // (covers edits made through shell commands); without either signal, a dirty tree is enough
  const changed = st.data.edited || (st.data.startTree ? st.data.startTree !== tree : !AGENTS[ev.agent]?.hooks);
  if (!changed) return null;
  const lv = readLastVerify(ctx);
  if (lv && lv.ok && !lv.partial && lv.tree && lv.tree === tree) return null;
  const look = ctx.config.verify?.steps?.includes("look") ? lookStatus(ctx) : { ok: true };
  const why = !lv ? "verify has never run" : !lv.ok ? "the last verify failed" : "files changed since the last successful verify";
  return {
    block: mode === "block",
    reason: `Unverified changes (${why}). Run \`node ${ctx.harnessRel}/bin/harness.mjs verify\`, fix failures, then append a handoff entry to ${ctx.config.state?.progress || "docs/PROGRESS.md"} before finishing.${look.ok ? "" : `\nScreens: ${look.summary}.\n${look.details}`}`,
  };
}

/** Entry point used by the CLI. Never throws: gates fail closed, feedback fails silent. */
export async function runHook(ctx, event, declaredAgent, stdinText, deps) {
  let payload = {};
  let badInput = null;
  try {
    payload = stdinText && stdinText.trim() ? JSON.parse(stdinText) : {};
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("payload is not a JSON object");
  } catch (err) {
    badInput = err.message;
    payload = {};
  }
  const agent = AGENTS[declaredAgent] ? declaredAgent : "claude";
  const doctor = `node ${ctx.harnessRel}/bin/harness.mjs doctor`;
  const host = detectHost(payload);
  // Several agents also execute .claude/settings.json hooks: let the host's native adapter answer instead.
  if (host && host !== agent && agent === "claude" && (ctx.config.agents?.enabled || []).includes(host)) return { stdout: "", exitCode: 0 };
  const failClosed = ctx.config.hooks?.failClosed ?? ctx.config.project?.tier !== "mvp";
  if (badInput && event === "pre-tool" && failClosed) {
    return respondPre(agent, "deny", `harness hook received unreadable input (${badInput}). Failing closed; ask the user to run \`${doctor}\`.`, event, {});
  }
  try {
    const ev = normalize(payload, agent);
    if (event === "pre-tool") {
      const r = handlePreTool(ctx, ev);
      return respondPre(agent, r.decision, r.reason, event, payload);
    }
    if (event === "post-tool") {
      const r = await handlePostTool(ctx, ev, deps);
      return respondPost(agent, r.text, { block: r.block });
    }
    if (event === "session-start") return respondSession(agent, handleSessionStart(ctx, ev));
    if (event === "stop") {
      const r = handleStop(ctx, ev);
      return r ? respondStop(agent, r.reason, { block: r.block }) : { stdout: "", exitCode: 0 };
    }
    return { stdout: "", stderr: `[harness] unknown hook event "${event}"`, exitCode: 0 };
  } catch (err) {
    if (event === "pre-tool" && failClosed) {
      return respondPre(agent, "deny", `harness hook error (${err.message}). Failing closed; ask the user to run \`${doctor}\`.`, event, {});
    }
    return { stdout: "", stderr: `[harness] hook error: ${err.message}`, exitCode: 0 };
  }
}
