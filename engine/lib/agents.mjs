// Agent capability matrix (verified against official docs, 2026-12; see references/agent-adapters.md).
// Everything agent-specific lives here: hook config files, payload dialects, scoped-rule formats,
// skills directories and ignore files. The rest of the engine is agent-neutral.

export const AGENTS = {
  claude: {
    name: "Claude Code",
    skills: [".claude/skills"],
    hooks: { file: ".claude/settings.json", dialect: "claude", ask: true },
    scopedRules: "claude",
    instructions: "CLAUDE.md imports @AGENTS.md (Claude reads AGENTS.md only when no CLAUDE.md exists)",
  },
  codex: {
    name: "OpenAI Codex",
    skills: [".agents/skills"],
    hooks: { file: ".codex/hooks.json", dialect: "codex", ask: false },
    scopedRules: null,
    instructions: "AGENTS.md (root → cwd only)",
  },
  antigravity: {
    name: "Google Antigravity",
    skills: [".agents/skills"],
    hooks: { file: ".agents/hooks.json", dialect: "antigravity", ask: true },
    scopedRules: "antigravity",
    instructions: "AGENTS.md + .agents/rules/",
  },
  gemini: {
    name: "Gemini CLI (legacy)",
    skills: [".agents/skills"],
    hooks: { file: ".gemini/settings.json", dialect: "gemini", ask: false },
    scopedRules: null,
    ignore: ".geminiignore",
    instructions: ".gemini/settings.json context.fileName → AGENTS.md",
  },
  cursor: {
    name: "Cursor / Grok Build",
    skills: [".agents/skills"],
    hooks: { file: ".cursor/hooks.json", dialect: "cursor", ask: "shell" },
    scopedRules: "cursor",
    ignore: ".cursorignore",
    instructions: "AGENTS.md + .cursor/rules/*.mdc",
  },
  copilot: {
    name: "GitHub Copilot",
    skills: [".agents/skills"],
    hooks: { file: ".github/hooks/harness.json", dialect: "copilot", ask: true },
    scopedRules: "copilot",
    instructions: "AGENTS.md + .github/instructions/*.instructions.md",
  },
  devin: {
    name: "Devin Desktop / Windsurf",
    skills: [".agents/skills"],
    hooks: { file: ".devin/hooks.v1.json", dialect: "devin", ask: false },
    scopedRules: "devin",
    ignore: ".devinignore",
    instructions: "AGENTS.md + .devin/rules/",
  },
  kiro: {
    name: "Kiro",
    skills: [".kiro/skills"],
    hooks: { file: ".kiro/hooks/harness.json", dialect: "kiro", ask: true },
    scopedRules: "kiro",
    ignore: ".kiroignore",
    instructions: "AGENTS.md + .kiro/steering/",
  },
  droid: {
    name: "Factory Droid",
    skills: [".agents/skills"],
    hooks: { file: ".factory/hooks.json", dialect: "droid", ask: false },
    scopedRules: null,
    instructions: "AGENTS.md",
  },
  cline: {
    name: "Cline",
    skills: [".cline/skills"],
    hooks: null,
    scopedRules: "cline",
    ignore: ".clineignore",
    instructions: "AGENTS.md + .clinerules/",
  },
  opencode: { name: "OpenCode", skills: [".agents/skills"], hooks: null, scopedRules: null, instructions: "AGENTS.md" },
  amp: { name: "Amp", skills: [".agents/skills"], hooks: null, scopedRules: null, instructions: "AGENTS.md" },
  zed: { name: "Zed", skills: [".agents/skills"], hooks: null, scopedRules: null, instructions: "AGENTS.md (first match only)" },
  junie: { name: "JetBrains Junie", skills: [".agents/skills"], hooks: null, scopedRules: null, instructions: "AGENTS.md" },
  goose: { name: "Goose", skills: [".agents/skills"], hooks: null, scopedRules: null, instructions: "AGENTS.md" },
  aider: { name: "Aider", skills: [], hooks: null, scopedRules: null, ignore: ".aiderignore", instructions: ".aider.conf.yml read: AGENTS.md" },
};

export const AGENT_IDS = Object.keys(AGENTS);

/** Which agent is actually calling, from payload fingerprints (several agents also run .claude/settings.json hooks). */
export function detectHost(payload) {
  if (!payload || typeof payload !== "object") return null;
  if ("cursor_version" in payload) return "cursor";
  if (payload.toolCall && ("conversationId" in payload || "workspacePaths" in payload)) return "antigravity";
  if ("workspaceRoot" in payload && "toolInput" in payload) return "cursor"; // Grok Build shares the cursor adapter
  if ("toolArgs" in payload || ("toolName" in payload && "sessionId" in payload)) return "copilot";
  if ("prompt_id" in payload) return "devin";
  if ("turn_id" in payload) return "codex";
  return null;
}

// ------------------------------------------------------------------ hook configs

const EVENTS = ["pre-tool", "post-tool", "session-start", "stop"];

function cmd(base, event, agent) {
  return `${base} hook ${event} --agent ${agent}`;
}

/**
 * Returns the hook configuration fragment for an agent. `h` = harness dir relative to root.
 * Shape: { file, merge(existingJson) => json }  — merge removes previous harness entries first.
 */
export function hookConfig(agentId, h) {
  const rel = `${h}/bin/harness.mjs`;
  const isOurs = (s) => typeof s === "string" && s.includes("harness.mjs") && s.includes(" hook ");
  // Remove only the harness's own entries; everything the user wrote survives untouched
  // (groups without a `hooks` array, empty groups, and non-event keys such as `version` or `$schema`).
  const stripClaudeLike = (hooks) => {
    const out = {};
    for (const [ev, groups] of Object.entries(hooks || {})) {
      if (!Array.isArray(groups)) {
        out[ev] = groups;
        continue;
      }
      const kept = [];
      for (const g of groups) {
        if (g && Array.isArray(g.hooks)) {
          const inner = g.hooks.filter((x) => !isOurs(x?.command));
          if (inner.length || g.hooks.length === 0) kept.push({ ...g, hooks: inner });
        } else if (!isOurs(g?.command)) kept.push(g);
      }
      if (kept.length) out[ev] = kept;
    }
    return out;
  };
  const claudeLike = (base, agent, m) => ({
    PreToolUse: [{ matcher: m.pre, hooks: [{ type: "command", command: cmd(base, "pre-tool", agent) }] }],
    PostToolUse: [{ matcher: m.post, hooks: [{ type: "command", command: cmd(base, "post-tool", agent) }] }],
    SessionStart: [{ hooks: [{ type: "command", command: cmd(base, "session-start", agent) }] }],
    Stop: [{ hooks: [{ type: "command", command: cmd(base, "stop", agent) }] }],
  });
  const mergeEvents = (existing, ours) => {
    const out = { ...existing };
    for (const [ev, groups] of Object.entries(ours)) out[ev] = [...(Array.isArray(out[ev]) ? out[ev] : []), ...groups];
    return out;
  };

  switch (agentId) {
    case "claude": {
      const base = `node "$CLAUDE_PROJECT_DIR/${rel}"`;
      const ours = claudeLike(base, "claude", {
        pre: "Bash|PowerShell|Read|Write|Edit|MultiEdit|NotebookEdit|Grep|Glob",
        post: "Read|Write|Edit|MultiEdit|NotebookEdit",
      });
      return {
        file: AGENTS.claude.hooks.file,
        merge(json = {}) {
          return { ...json, hooks: mergeEvents(stripClaudeLike(json.hooks), ours) };
        },
      };
    }
    case "codex": {
      const base = `node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/${rel}"`;
      const ours = claudeLike(base, "codex", { pre: "Bash|apply_patch|Edit|Write", post: "apply_patch|Edit|Write|Read" });
      return { file: AGENTS.codex.hooks.file, merge: (json = {}) => ({ ...json, hooks: mergeEvents(stripClaudeLike(json.hooks), ours) }) };
    }
    case "gemini": {
      const base = `node "$GEMINI_PROJECT_DIR/${rel}"`;
      const ours = {
        BeforeTool: [{ matcher: "run_shell_command|write_file|replace|read_file|read_many_files", hooks: [{ type: "command", command: cmd(base, "pre-tool", "gemini"), timeout: 15000 }] }],
        AfterTool: [{ matcher: "write_file|replace|read_file", hooks: [{ type: "command", command: cmd(base, "post-tool", "gemini"), timeout: 30000 }] }],
        SessionStart: [{ hooks: [{ type: "command", command: cmd(base, "session-start", "gemini") }] }],
        AfterAgent: [{ hooks: [{ type: "command", command: cmd(base, "stop", "gemini") }] }],
      };
      return {
        file: AGENTS.gemini.hooks.file,
        merge(json = {}) {
          const fileNames = new Set([...(json.context?.fileName ? [].concat(json.context.fileName) : []), "AGENTS.md", "GEMINI.md"]);
          return { ...json, context: { ...(json.context || {}), fileName: [...fileNames] }, hooks: mergeEvents(stripClaudeLike(json.hooks), ours) };
        },
      };
    }
    case "antigravity": {
      const base = `node ${rel}`;
      const ours = {
        "harness-pre-tool": { PreToolUse: [{ matcher: "run_command|write_file|edit_file|view_file|read_file", hooks: [{ type: "command", command: cmd(base, "pre-tool", "antigravity"), timeout: 30 }] }] },
        "harness-post-tool": { PostToolUse: [{ matcher: "write_file|edit_file", hooks: [{ type: "command", command: cmd(base, "post-tool", "antigravity"), timeout: 60 }] }] },
        "harness-session": { SessionStart: [{ type: "command", command: cmd(base, "session-start", "antigravity") }] },
        "harness-stop": { Stop: [{ type: "command", command: cmd(base, "stop", "antigravity") }] },
      };
      return {
        file: AGENTS.antigravity.hooks.file,
        merge(json = {}) {
          const out = {};
          for (const [k, v] of Object.entries(json)) if (!k.startsWith("harness-")) out[k] = v;
          return { ...out, ...ours };
        },
      };
    }
    case "cursor": {
      const base = `node ${rel}`;
      const ours = {
        beforeShellExecution: [{ command: cmd(base, "pre-tool", "cursor"), failClosed: true }],
        preToolUse: [{ command: cmd(base, "pre-tool", "cursor"), matcher: "Read|Write|Delete|Grep", failClosed: true }],
        postToolUse: [{ command: cmd(base, "post-tool", "cursor"), matcher: "Write|Read" }],
        sessionStart: [{ command: cmd(base, "session-start", "cursor") }],
        stop: [{ command: cmd(base, "stop", "cursor") }],
      };
      return {
        file: AGENTS.cursor.hooks.file,
        merge(json = {}) {
          const hooks = {};
          for (const [ev, list] of Object.entries(json.hooks || {})) {
            const kept = (list || []).filter((x) => !isOurs(x.command));
            if (kept.length) hooks[ev] = kept;
          }
          for (const [ev, list] of Object.entries(ours)) hooks[ev] = [...(hooks[ev] || []), ...list];
          return { version: json.version || 1, ...json, hooks };
        },
      };
    }
    case "copilot": {
      const base = `node ${rel}`;
      const entry = (event, matcher, timeoutSec) => ({ type: "command", ...(matcher ? { matcher } : {}), bash: cmd(base, event, "copilot"), powershell: cmd(base, event, "copilot"), timeoutSec });
      return {
        file: AGENTS.copilot.hooks.file,
        merge: () => ({
          version: 1,
          hooks: {
            preToolUse: [entry("pre-tool", "bash|powershell|edit|create|view|apply_patch|str_replace_editor", 30)],
            postToolUse: [entry("post-tool", "edit|create|view|apply_patch|str_replace_editor", 60)],
            sessionStart: [entry("session-start", null, 30)],
            agentStop: [entry("stop", null, 30)],
          },
        }),
      };
    }
    case "devin": {
      const base = `node "$DEVIN_PROJECT_DIR/${rel}"`;
      const ours = claudeLike(base, "devin", { pre: "^(exec|edit|write|apply_patch|read)$", post: "^(edit|write|apply_patch|read)$" });
      return { file: AGENTS.devin.hooks.file, merge: (json = {}) => mergeEvents(stripClaudeLike(json), ours) };
    }
    case "kiro": {
      const base = `node ${rel}`;
      return {
        file: AGENTS.kiro.hooks.file,
        merge: () => ({
          version: "v1",
          hooks: [
            { name: "harness-pre-shell", trigger: "PreToolUse", matcher: "shell", action: { type: "command", command: cmd(base, "pre-tool", "kiro") } },
            { name: "harness-pre-write", trigger: "PreToolUse", matcher: "write", action: { type: "command", command: cmd(base, "pre-tool", "kiro") } },
            { name: "harness-post-write", trigger: "PostToolUse", matcher: "write", action: { type: "command", command: cmd(base, "post-tool", "kiro") } },
            { name: "harness-session", trigger: "SessionStart", action: { type: "command", command: cmd(base, "session-start", "kiro") } },
            { name: "harness-stop", trigger: "Stop", action: { type: "command", command: cmd(base, "stop", "kiro") } },
          ],
        }),
      };
    }
    case "droid": {
      const base = `node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/${rel}"`;
      const ours = claudeLike(base, "droid", { pre: "Execute|Edit|Create|ApplyPatch|Read", post: "Edit|Create|ApplyPatch|Read" });
      ours.PreToolUse[0].hooks[0].onFailure = "block";
      return { file: AGENTS.droid.hooks.file, merge: (json = {}) => mergeEvents(stripClaudeLike(json), ours) };
    }
    default:
      return null;
  }
}

export { EVENTS as HOOK_EVENTS };

// ------------------------------------------------------------------ scoped rules

const yamlStr = (s) => JSON.stringify(String(s));

/** Render a native path-scoped rules file for an agent. Returns { path, content } or null. */
export function scopedRuleFile(agentId, { slug, title, globs, body, source }) {
  const note = `<!-- generated by \`harness sync\` from ${source} — do not edit; edit the source rule and re-run sync -->`;
  const list = (indent = "  ") => globs.map((g) => `${indent}- ${yamlStr(g)}`).join("\n");
  const csv = globs.join(", ");
  switch (AGENTS[agentId]?.scopedRules) {
    case "claude":
      return { path: `.claude/rules/harness-${slug}.md`, content: `---\npaths:\n${list()}\n---\n${note}\n# ${title}\n\n${body}` };
    case "cursor":
      return { path: `.cursor/rules/harness-${slug}.mdc`, content: `---\ndescription: ${yamlStr(title)}\nglobs: ${csv}\nalwaysApply: false\n---\n${note}\n# ${title}\n\n${body}` };
    case "copilot":
      return { path: `.github/instructions/harness-${slug}.instructions.md`, content: `---\napplyTo: ${yamlStr(globs.join(","))}\n---\n${note}\n# ${title}\n\n${body}` };
    case "antigravity":
      return { path: `.agents/rules/harness-${slug}.md`, content: `---\ntrigger: glob\nglobs: ${yamlStr(csv)}\ndescription: ${yamlStr(title)}\n---\n${note}\n# ${title}\n\n${body}` };
    case "devin":
      return { path: `.devin/rules/harness-${slug}.md`, content: `---\ntrigger: glob\nglobs: ${yamlStr(csv)}\ndescription: ${yamlStr(title)}\n---\n${note}\n# ${title}\n\n${body}` };
    case "kiro":
      return {
        path: `.kiro/steering/harness-${slug}.md`,
        content: `---\ninclusion: fileMatch\nfileMatchPattern: ${globs.length === 1 ? yamlStr(globs[0]) : `[${globs.map(yamlStr).join(", ")}]`}\n---\n${note}\n# ${title}\n\n${body}`,
      };
    case "cline":
      return { path: `.clinerules/harness-${slug}.md`, content: `---\npaths:\n${list()}\n---\n${note}\n# ${title}\n\n${body}` };
    default:
      return null;
  }
}
