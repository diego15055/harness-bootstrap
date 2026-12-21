import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const PATTERNS = [
  [/\bdangerouslySetInnerHTML\s*=/, "dangerouslySetInnerHTML"],
  [/\sv-html\s*=/, "v-html"],
  [/\{@html\s/, "{@html}"],
  [/\[innerHTML\]\s*=/, "[innerHTML] binding"],
  [/\.(?:innerHTML|outerHTML)\s*\+?=(?!=)(?!\s*(?:""|''|``))/, "innerHTML/outerHTML assignment"],
  [/\.insertAdjacentHTML\s*\(|\bdocument\.write(?:ln)?\s*\(/, "raw HTML insertion"],
  [/\bbypassSecurityTrust(?:Html|Script|Style|Url|ResourceUrl)\s*\(/, "Angular sanitizer bypass"],
  [/\bmark_safe\s*\(|\|\s*safe\b|\bMarkup\s*\(/, "template auto-escaping disabled"],
  [/\bHtml\.Raw\s*\(|@Html\.Raw\b/, "Html.Raw"],
  [/\btemplate\.HTML\s*\(/, "Go template.HTML bypasses escaping"],
];
const SANITIZED = /\b(?:DOMPurify\.sanitize|sanitizeHtml|sanitize\(|bleach\.clean|nh3\.clean|xss\(|purify\()/;

export default {
  id: "dangerous-html",
  title: "Unescaped HTML rendering",
  rules: ["SEC-WEB-01", "FE-SEC-03", "AI-LLM-02"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,vue,svelte,astro,html,htm,py,go,cs,cshtml,razor,php,rb,erb,jinja,j2,njk,hbs}"],
  fix: "Render text, not HTML. If HTML is required, sanitize it with a maintained sanitizer (DOMPurify, bleach/nh3) at the point of rendering and keep a strict CSP.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const clean = stripComments(content, lang);
    const lines = clean.split("\n");
    const out = [];
    const seen = new Set();
    for (const [re, msg] of PATTERNS) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        if (SANITIZED.test(lines[m.line - 1] || "") || SANITIZED.test(lines[m.line] || "")) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: `${msg} without visible sanitization` });
      }
    }
    return out;
  },
};
