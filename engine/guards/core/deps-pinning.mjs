import path from "node:path";

const FLOATING = /^(\*|x|latest|next|>=?.*|.*\|\|.*|)$/i;

function lineOf(lines, needle) {
  const i = lines.findIndex((l) => l.includes(needle));
  return i === -1 ? 1 : i + 1;
}

export default {
  id: "deps-pinning",
  title: "Floating or unpinned dependency",
  rules: ["CODE-07", "SEC-SUPPLY-01", "SEC-SUPPLY-02", "IAC-08", "CTR-02", "ML-01", "MOB-09", "AI-LLM-11"],
  severity: "warning",
  include: ["**/package.json", "**/requirements*.txt", "**/Dockerfile*", "**/*.dockerfile", "**/Containerfile*", ".github/workflows/*.y*ml", ".github/actions/**/action.y*ml"],
  options: { actionsSeverity: "warning" },
  fix: "Pin exact versions (or digests/commit SHAs) and commit the lockfile so builds are reproducible and reviewed.",
  scan({ file, content, lines, options, component }) {
    const out = [];
    const base = path.posix.basename(file);
    if (base === "package.json") {
      let pkg;
      try {
        pkg = JSON.parse(content);
      } catch {
        return [{ line: 1, message: "package.json is not valid JSON" }];
      }
      // Published libraries declare compatible ranges for consumers (LIB-06); only their dev tooling is pinned here.
      const fields = component?.archetype === "library" ? ["devDependencies"] : ["dependencies", "devDependencies", "optionalDependencies"];
      for (const field of fields) {
        for (const [name, spec] of Object.entries(pkg[field] || {})) {
          const s = String(spec).trim();
          if (/^(workspace:|file:|link:|portal:|catalog:)/.test(s)) continue;
          if (FLOATING.test(s)) out.push({ line: lineOf(lines, `"${name}"`), message: `${name}@"${s}" floats (${field})` });
          else if (/^(git(\+\w+)?:|github:|https?:)/.test(s) && !/#[0-9a-f]{7,40}$/.test(s)) out.push({ line: lineOf(lines, `"${name}"`), message: `${name} points at a moving git/url ref` });
        }
      }
    } else if (/^requirements.*\.txt$/.test(base)) {
      lines.forEach((l, i) => {
        const t = l.replace(/#.*/, "").trim();
        if (!t || t.startsWith("-") || t.includes("==") || t.includes(" @ ") || /--hash=/.test(t)) return;
        out.push({ line: i + 1, message: `unpinned requirement "${t}" (use == and a lock/hash file)` });
      });
    } else if (/(Dockerfile|Containerfile|\.dockerfile)/i.test(base)) {
      lines.forEach((l, i) => {
        const m = /^\s*FROM\s+(?:--platform=\S+\s+)?([^\s]+)/i.exec(l);
        if (!m) return;
        const img = m[1];
        if (img === "scratch" || /^\$/.test(img) || img.includes("@sha256:")) return;
        const stageRef = lines.slice(0, i).some((x) => new RegExp(`\\bAS\\s+${img.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(x));
        if (stageRef) return;
        const tag = img.includes(":") ? img.split(":").pop() : "";
        if (!tag || tag === "latest") out.push({ line: i + 1, message: `base image "${img}" has no fixed tag` });
      });
    } else {
      lines.forEach((l, i) => {
        const m = /^\s*-?\s*uses:\s*["']?([^"'\s#]+)/.exec(l);
        if (!m) return;
        const ref = m[1];
        if (ref.startsWith("./") || ref.startsWith("docker://")) return;
        const at = ref.split("@")[1] || "";
        if (!/^[0-9a-f]{40}$/.test(at)) out.push({ line: i + 1, message: `action ${ref} is not pinned to a commit SHA`, severity: options.actionsSeverity || "warning", fix: "Pin to the full 40-char commit SHA and keep the version in a comment (`uses: owner/repo@<sha> # v4.2.0`); tools such as pinact or Renovate can do it." });
      });
    }
    return out;
  },
  scanProject({ files }) {
    const out = [];
    const set = new Set(files);
    const locks = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock", "npm-shrinkwrap.json"];
    const rootHasLock = locks.some((l) => set.has(l));
    for (const f of files) {
      if (path.posix.basename(f) !== "package.json" || f.includes("node_modules/")) continue;
      const dir = path.posix.dirname(f);
      const local = locks.some((l) => set.has(dir === "." ? l : `${dir}/${l}`));
      if (!local && !rootHasLock) out.push({ file: f, line: 1, message: "package.json without a committed lockfile" });
    }
    return out;
  },
};
