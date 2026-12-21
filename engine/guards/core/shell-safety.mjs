import { stripComments, findAll } from "../../lib/scan.mjs";

export default {
  id: "shell-safety",
  title: "Unsafe shell construct",
  rules: ["SEC-SUPPLY-02"],
  severity: "error",
  include: ["**/*.{sh,bash,zsh}", "**/Dockerfile*", "**/*.dockerfile", "**/Makefile", "**/*.mk", "**/Justfile", "**/justfile"],
  fix: "Download to a file, verify a checksum/signature, then execute; guard variables in destructive commands with ${VAR:?}; start bash scripts with `set -euo pipefail`.",
  scan({ file, content, lines }) {
    const out = [];
    const clean = stripComments(content, "hash");
    for (const m of findAll(clean, /\b(?:curl|wget)\b[^\n|;&]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/)) out.push({ line: m.line, message: "remote script piped into a shell" });
    for (const m of findAll(clean, /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f?\s+["']?\$\{?[A-Za-z_]\w*(?![\w:?])\}?["']?\/?/)) {
      if (/:\?/.test(m.match)) continue;
      out.push({ line: m.line, message: "rm -r on an unguarded variable (empty value deletes from /)" });
    }
    for (const m of findAll(clean, /\bchmod\s+(?:-R\s+)?(?:0?777|a\+rwx)\b/)) out.push({ line: m.line, message: "world-writable permissions" });
    for (const m of findAll(clean, /\beval\s+["']?\$/)) out.push({ line: m.line, message: "eval of variable content", severity: "warning" });
    if (/\.(sh|bash)$/.test(file) && /^#!.*\b(bash|sh)\b/.test(lines[0] || "") && !/^\s*set\s+-[a-z]*e/m.test(content)) {
      out.push({ line: 1, message: "script does not fail fast (add `set -euo pipefail`)", severity: "warning" });
    }
    return out;
  },
};
