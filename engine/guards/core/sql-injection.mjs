import { stripComments, findAll, isTestFile, sourceLang } from "../../lib/scan.mjs";

const SQL = "(?:SELECT\\s[\\s\\S]{0,200}?\\sFROM|INSERT\\s+INTO|UPDATE\\s+\\S+\\s+SET|DELETE\\s+FROM|MERGE\\s+INTO|WITH\\s+\\w+\\s+AS\\s*\\(|ORDER\\s+BY|WHERE\\s)";
const CHECKS = {
  javascript: [
    // untagged template literal with SQL and interpolation (tagged sql`` / Prisma.sql`` are parameterized)
    [new RegExp(`(?<![\\w$.)\\]])\`[^\`]*${SQL}[^\`]*\\$\\{`, "i"), "SQL built with template-literal interpolation"],
    [new RegExp(`\\.(?:query|execute|raw|\\$queryRawUnsafe|\\$executeRawUnsafe|unsafe)\\s*\\(\\s*(?:"[^"]*${SQL}[^"]*"|'[^']*${SQL}[^']*')\\s*\\+`, "i"), "SQL built with string concatenation"],
    [/\$(?:query|execute)RawUnsafe\s*\(/, "Prisma *Unsafe raw query"],
  ],
  python: [
    [new RegExp(`\\.(?:execute|executemany|raw|text)\\s*\\(\\s*f["'][^"']*${SQL}`, "i"), "SQL built with an f-string"],
    [new RegExp(`\\.(?:execute|executemany|raw)\\s*\\(\\s*(?:"[^"]*${SQL}[^"]*"|'[^']*${SQL}[^']*')\\s*(?:%|\\+|\\.format\\()`, "i"), "SQL built with %, + or .format()"],
  ],
  go: [[/\.(?:Query|QueryRow|Exec|QueryContext|QueryRowContext|ExecContext)\s*\([^)]*(?:fmt\.Sprintf\(|"\s*\+\s*\w)/, "SQL built with Sprintf/concatenation"]],
  java: [[new RegExp(`\\.(?:executeQuery|executeUpdate|execute|prepareStatement|createQuery|createNativeQuery)\\s*\\(\\s*"[^"]*${SQL}[^"]*"\\s*\\+`, "i"), "SQL built with string concatenation"]],
  kotlin: [[new RegExp(`"[^"]*${SQL}[^"]*\\$\\{?\\w`, "i"), "SQL built with string templates"]],
  csharp: [[new RegExp(`(?:SqlCommand|ExecuteSqlRaw|FromSqlRaw|ExecuteSqlCommand)\\s*\\(\\s*(?:\\$"|"[^"]*"\\s*\\+)`, "i"), "SQL built with interpolation/concatenation"]],
  php: [[new RegExp(`->(?:query|exec|prepare)\\s*\\(\\s*(?:"[^"]*${SQL}[^"]*"|'[^']*${SQL}[^']*')\\s*\\.\\s*\\$`, "i"), "SQL built with string concatenation"]],
  ruby: [[/\.(?:where|find_by_sql|execute|select|order)\s*\(\s*"[^"]*#\{/, "SQL built with string interpolation"]],
};

export default {
  id: "sql-injection",
  title: "SQL built from strings",
  rules: ["SEC-INPUT-02"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,py,go,java,kt,cs,php,rb}"],
  fix: "Use bind parameters ($1, ?, :name) or a tagged template that parameterizes (sql`...`). Identifiers (table/column names) must come from an allowlist, never from input.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const sl = sourceLang(file);
    const checks = CHECKS[sl === "typescript" ? "javascript" : sl] || [];
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const [re, msg] of checks) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg });
      }
    }
    return out;
  },
};
