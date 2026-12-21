import fs from "node:fs";
import path from "node:path";
import { readText, isDir } from "./util.mjs";
import { normalizePath } from "./glob.mjs";

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Parse simple YAML frontmatter (scalars and folded `>-` / `|` blocks). */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: null, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let [, key, value] = kv;
    if (/^[>|]-?$/.test(value.trim())) {
      const folded = value.trim().startsWith(">");
      const buf = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1] === "")) buf.push(lines[++i].trim());
      value = folded ? buf.join(" ").replace(/\s+/g, " ").trim() : buf.join("\n");
    } else value = value.trim().replace(/^["']|["']$/g, "");
    data[key] = value;
  }
  return { data, body: text.slice(m[0].length) };
}

export function skillsDir(ctx) {
  return path.join(ctx.harnessDir, "skills");
}

export function loadSkills(ctx) {
  const dir = skillsDir(ctx);
  const skills = [];
  const errors = [];
  if (!isDir(dir)) return { skills, errors };
  for (const name of fs.readdirSync(dir).sort()) {
    const sdir = path.join(dir, name);
    if (!isDir(sdir)) continue;
    const file = path.join(sdir, "SKILL.md");
    const relFile = normalizePath(path.relative(ctx.root, file));
    const text = readText(file);
    if (text == null) {
      errors.push({ file: relFile, message: "missing SKILL.md" });
      continue;
    }
    const { data, body } = parseFrontmatter(text);
    if (!data) {
      errors.push({ file: relFile, message: "missing YAML frontmatter (name, description)" });
      continue;
    }
    if (data.name !== name) errors.push({ file: relFile, message: `frontmatter name "${data.name}" must equal directory name "${name}"` });
    if (!NAME_RE.test(name) || name.length > 64) errors.push({ file: relFile, message: "name must be 1–64 chars of a-z, 0-9 and single hyphens" });
    if (!data.description || data.description.length > 1024) errors.push({ file: relFile, message: "description is required and must be ≤ 1024 chars" });
    const lines = body.split("\n").length;
    if (lines > 500) errors.push({ file: relFile, message: `body has ${lines} lines (spec recommends < 500); move detail to references/` });
    skills.push({ name, dir: sdir, file, description: data.description || "", lines });
  }
  return { skills, errors };
}

/** Recursively list files of a directory as relative POSIX paths. */
export function listTree(dir) {
  const out = [];
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const r = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.push(r);
    }
  };
  if (isDir(dir)) walk(dir, "");
  return out.sort();
}
