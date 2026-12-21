// `harness new <kind> <name>` — correctly-shaped stubs so the harness grows consistently.
import fs from "node:fs";
import path from "node:path";
import { exists, readText, writeFileSafe, slugify, today, isDir } from "./util.mjs";
import { parseRules } from "./rules.mjs";

export function newArtifact(ctx, kind, name, flags = {}) {
  const root = ctx.root;
  const h = ctx.harnessDir;
  switch (kind) {
    case "adr": {
      const dir = path.join(root, "docs/adr");
      const nums = isDir(dir) ? fs.readdirSync(dir).map((f) => parseInt(f.slice(0, 4), 10)).filter(Number.isFinite) : [];
      const n = String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, "0");
      const file = path.join(dir, `${n}-${slugify(name)}.md`);
      writeNew(file, `# ADR-${n} · ${name}\n\n- **Status:** Proposed\n- **Date:** ${today()}\n- **Deciders:** <names/roles>\n- **References:** <standards, issues, prior ADRs>\n\n## Context\n<The forces at play: what problem, which constraints, what happens if we do nothing. 3–8 lines.>\n\n## Decision\n<What the system does and what is forbidden, stated verifiably.>\n\n## Alternatives considered\n- **<Option A>** — why rejected.\n- **<Option B>** — why rejected.\n\n## Consequences\n- **Positive:** …\n- **Costs / risks accepted:** …\n- **Follow-ups:** …\n\n## Verification\nRules <IDs> · guards <ids> · tests <paths> that enforce this decision; what review checks.\n`);
      return file;
    }
    case "plan": {
      const file = path.join(root, ctx.config.state?.plans || "docs/plans", "active", `${today()}-${slugify(name)}.md`);
      writeNew(file, `# ${name}\n\n- **Status:** active · **Owner:** <human> · **Started:** ${today()}\n- **Brief/issue:** <link>\n\n## Goal\n<One paragraph: the outcome and how a user notices it.>\n\n## Out of scope\n- <explicitly not part of this plan>\n\n## Acceptance criteria\n- [ ] <observable behaviour, testable>\n\n## Steps\n- [ ] 1. <small, verifiable step — names the files/components it touches>\n- [ ] 2. …\n- [ ] Final: \`node ${ctx.harnessRel}/bin/harness.mjs verify\` green; PROGRESS.md updated\n\n## Decisions & notes\n<Decisions taken while executing (link ADRs). Surprises. Things the next session must know.>\n`);
      return file;
    }
    case "skill": {
      const slug = slugify(name);
      const file = path.join(h, "skills", slug, "SKILL.md");
      writeNew(file, `---\nname: ${slug}\ndescription: >-\n  <When to use this skill: the trigger, in one or two sentences. Agents load skills by this text.>\n---\n\n# ${name}\n\n## When to use\n- <trigger>\n\n## Steps\n1. \`node ${ctx.harnessRel}/bin/harness.mjs rules-for <paths>\` for every path you will touch.\n2. <the procedure>\n3. \`node ${ctx.harnessRel}/bin/harness.mjs verify\` before reporting done.\n\n## Done when\n- <checkable outcome>\n`);
      return file;
    }
    case "guard": {
      const id = slugify(name);
      const file = path.join(h, "guards", `${id}.mjs`);
      writeNew(file, `import { stripComments, matchLines, isTestFile } from "../lib/scan.mjs";\n\nexport default {\n  id: "${id}",\n  title: "<what this guard detects>",\n  rules: ["<RULE-ID-01>"],\n  severity: "error",\n  include: ["**/*.{ts,tsx,js,jsx,py,go}"],\n  exclude: [],\n  fix: "<what the agent must do instead>",\n  scan({ file, content, lang }) {\n    if (isTestFile(file)) return [];\n    return matchLines(stripComments(content, lang), /<pattern>/, "<message>");\n  },\n};\n`);
      const ev = path.join(h, "evals", id);
      writeNew(path.join(ev, "bad.ts"), `// must produce at least one finding\n`);
      writeNew(path.join(ev, "good.ts"), `// must produce zero findings\n`);
      return file;
    }
    case "rule": {
      const prefix = String(name).toUpperCase().replace(/-\d+$/, "");
      const target = path.join(h, "rules", flags.file || `${prefix.split("-")[0].toLowerCase()}.md`);
      const text = readText(target) || `# ${prefix.split("-")[0]} rules\n\nProject rules. Format: harness/README.md ("Rule format").\n`;
      const used = parseRules(text).rules.filter((r) => r.id.startsWith(prefix + "-")).map((r) => parseInt(r.id.split("-").pop(), 10));
      const id = `${prefix}-${String((used.length ? Math.max(...used) : 0) + 1).padStart(2, "0")}`;
      const level = (flags.level || "MUST").toUpperCase();
      const stub = `\n### ${id} · ${level} · ${flags.title || "<imperative title>"}\n- scope: ${flags.scope || "@all"}\n- verify: review\n- origin: <ADR or incident>\n- tags: <tags>\n\n<Invariant in one sentence. How to comply. Allowed exception.>\n`;
      writeFileSafe(target, text.replace(/\s*$/, "\n") + stub);
      return `${target} (${id})`;
    }
    default:
      throw new Error(`unknown kind "${kind}" (adr | plan | skill | guard | rule)`);
  }
}

function writeNew(file, content) {
  if (exists(file)) throw new Error(`${file} already exists`);
  writeFileSafe(file, content);
}
