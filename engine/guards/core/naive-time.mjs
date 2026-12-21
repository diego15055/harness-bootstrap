import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const PATTERNS = [
  [/new Date\(\)\.toISOString\(\)\.(?:slice|substring|substr)\(\s*0\s*,\s*10\s*\)/, "calendar date taken in UTC (wrong day for non-UTC business time zones)"],
  [/\bdatetime\.(?:utcnow|utcfromtimestamp)\s*\(/, "naive UTC datetime (deprecated; use datetime.now(timezone.utc))"],
  [/\bdatetime\.now\(\s*\)/, "naive local datetime (pass a tz)"],
  [/\bLocalDateTime\.now\(\s*\)|\bLocalDate\.now\(\s*\)/, "LocalDateTime/LocalDate.now() without a ZoneId"],
  [/\bDateTime\.Now\b/, "DateTime.Now is server-local (use DateTimeOffset/UtcNow + explicit zone)"],
  [/\btimestamp(?!tz)\b(?!\s+with\s+time\s+zone)(?=\s*(?:,|\)|NOT\b|NULL\b|DEFAULT\b|$))/im, "TIMESTAMP without time zone (use timestamptz)"],
];

export default {
  id: "naive-time",
  title: "Time-zone-naive date/time handling",
  rules: ["TIME-01", "TIME-03", "FE-I18N-01"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,java,kt,cs,sql}"],
  fix: "Store instants in UTC (timestamptz); compute calendar boundaries in the business/tenant IANA zone, then convert to a UTC range; always pass an explicit zone when formatting.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const clean = stripComments(content, file.endsWith(".sql") ? "sql" : lang);
    const out = [];
    const seen = new Set();
    for (const [re, msg] of PATTERNS) {
      if (re.source.startsWith("\\btimestamp") && !/\.sql$/i.test(file) && !/migrations?\//.test(file)) continue;
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg });
      }
    }
    return out;
  },
};
