// GitHub Actions hardening: script injection, pull_request_target misuse, broad permissions.
const UNTRUSTED = /\$\{\{\s*(?:github\.event\.(?:issue|pull_request|comment|review|review_comment|discussion|discussion_comment|pages|commits|head_commit|workflow_run)\b[^}]*(?:title|body|message|name|label|ref|email|default_branch|page_name|head_branch)\b[^}]*|github\.head_ref)\s*\}\}/;

export default {
  id: "ci-hardening",
  title: "Insecure CI workflow",
  rules: ["SEC-SUPPLY-03", "CI-02", "CI-03", "CI-04", "CI-05"],
  severity: "error",
  include: [".github/workflows/*.y*ml", ".github/actions/**/action.y*ml"],
  fix: "Pass untrusted values through `env:` and quote them in the script; never check out PR head code in pull_request_target; declare least-privilege `permissions:` at the top.",
  scan({ file, lines, content }) {
    const out = [];
    let runIndent = -1;
    lines.forEach((l, i) => {
      const indent = l.search(/\S/);
      const run = /^(\s*)-?\s*run:\s*(.*)$/.exec(l);
      if (run) {
        const inline = run[2].trim();
        runIndent = /^[|>][-+]?$/.test(inline) ? l.indexOf("run:") : -1;
        if (inline && !/^[|>]/.test(inline) && UNTRUSTED.test(inline)) out.push({ line: i + 1, message: "untrusted event data interpolated into a shell script (script injection)" });
        return;
      }
      if (runIndent >= 0) {
        if (l.trim() && indent <= runIndent) runIndent = -1;
        else if (UNTRUSTED.test(l)) out.push({ line: i + 1, message: "untrusted event data interpolated into a shell script (script injection)" });
      }
      if (/\$\{\{\s*secrets\.[^}]+\}\}/.test(l) && /\b(echo|printf|cat)\b/.test(l)) out.push({ line: i + 1, message: "secret printed to the log" });
      if (/^\s*permissions:\s*write-all\b/.test(l)) out.push({ line: i + 1, message: "permissions: write-all grants every scope" });
    });
    if (file.includes("/workflows/")) {
      if (/^on:[\s\S]*\bpull_request_target\b/m.test(content) || /^\s*pull_request_target\s*:/m.test(content)) {
        const checkoutHead = /ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(sha|ref)/.test(content) || /github\.event\.pull_request\.head\.repo\.full_name/.test(content);
        if (checkoutHead) out.push({ line: lines.findIndex((l) => /pull_request\.head/.test(l)) + 1 || 1, message: "pull_request_target checks out untrusted PR code with a privileged token" });
      }
      if (!/^permissions:/m.test(content)) out.push({ line: 1, message: "no top-level `permissions:` (defaults may be read-write)", severity: "warning" });
    }
    return out;
  },
};
