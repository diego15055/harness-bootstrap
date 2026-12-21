import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const PATTERNS = [
  [/\b(?:it|test|describe|context|suite|specify)\.only\s*\(/, "focused test (.only) silently skips the rest of the suite", "error"],
  [/(?<![\w.])f(?:it|describe|context)\s*\(/, "focused test (fit/fdescribe)", "error"],
  [/\b(?:it|test|describe|context|suite)\.(?:skip|todo)\s*\(|(?<![\w.])x(?:it|describe|context|test)\s*\(/, "skipped test", "warning"],
  [/@pytest\.mark\.skip\s*(?:\(\s*\))?\s*$|@unittest\.skip\s*\(\s*\)/m, "skipped test without a reason", "warning"],
  [/@(?:Disabled|Ignore)\s*$/m, "disabled test without a reason", "warning"],
  [/\bt\.Skip(?:Now)?\(\s*\)/, "skipped Go test without a reason", "warning"],
  [/\bexpect\(\s*(?:true|1)\s*\)\.toBe\(\s*(?:true|1)\s*\)|\bassert\s+True\s*$|assertTrue\(\s*true\s*\)/m, "tautological assertion", "error"],
];

export default {
  id: "test-integrity",
  title: "Focused, skipped or vacuous test",
  rules: ["CORE-04", "TEST-05"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,rb,php,cs}"],
  fix: "Remove .only/fit, and do not skip or neuter tests to get green: fix the code or the test. A justified skip needs a reason and a linked issue.",
  scan({ file, content, lang }) {
    if (!isTestFile(file)) return [];
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const [re, msg, sev] of PATTERNS) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg, severity: sev });
      }
    }
    return out;
  },
};
