import { stripComments, lineIndex, lineAt } from "../../lib/scan.mjs";

const SQL_DESTRUCTIVE = [
  [/\bDROP\s+(?:TABLE|DATABASE|SCHEMA|VIEW|MATERIALIZED\s+VIEW|TYPE|FUNCTION|INDEX(?!\s+CONCURRENTLY))\b/i, "DROP"],
  [/\bALTER\s+TABLE\b[^;]*\bDROP\s+(?:COLUMN|CONSTRAINT)\b/i, "DROP COLUMN/CONSTRAINT"],
  [/\bALTER\s+TABLE\b[^;]*\bRENAME\s+(?:COLUMN|TO)\b/i, "RENAME (breaks running code)"],
  [/\bALTER\s+TABLE\b[^;]*\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i, "column type change (rewrites the table, may lose data)"],
  [/\bTRUNCATE\b/i, "TRUNCATE"],
];
const ORM_DESTRUCTIVE = /\b(?:op\.drop_(?:table|column|constraint)|migrations\.(?:RemoveField|DeleteModel|RenameField|RenameModel|AlterField)|remove_column|drop_table|rename_column|change_column|dropTable|dropColumn|renameColumn|dropIfExists|queryRunner\.(?:dropTable|dropColumn|renameColumn))\b/;

export default {
  id: "destructive-sql",
  title: "Destructive schema/data change in a migration",
  rules: ["DB-MIG-03", "DATA-03"],
  severity: "error",
  include: ["**/*.sql", "**/migrations/**", "**/migration/**", "**/db/migrate/**", "**/alembic/versions/**"],
  fix: "Use expand/contract: add the new shape, migrate data, switch code, and only drop in a later, separately reviewed migration once nothing reads the old shape. If this IS that contract step, annotate the line: `-- harness-ignore destructive-sql: contract phase of ADR-NNNN`.",
  scan({ content, lang, file }) {
    const out = [];
    const isSql = file.endsWith(".sql");
    const clean = stripComments(content, isSql ? "sql" : lang);
    const starts = lineIndex(clean);
    if (isSql || /\b(?:CREATE|ALTER|DROP)\s+TABLE\b/i.test(clean)) {
      let offset = 0;
      for (const stmt of clean.split(";")) {
        for (const [re, label] of SQL_DESTRUCTIVE) {
          const m = re.exec(stmt);
          if (m) out.push({ line: lineAt(starts, offset + m.index), message: `${label} in migration` });
        }
        const del = /\b(DELETE\s+FROM|UPDATE)\s+[\w."]+(?:\s+SET\b)?/i.exec(stmt);
        if (del && !/\bWHERE\b/i.test(stmt)) out.push({ line: lineAt(starts, offset + del.index), message: `${del[1].toUpperCase()} without WHERE affects every row` });
        offset += stmt.length + 1;
      }
    }
    if (!isSql) {
      clean.split("\n").forEach((l, i) => {
        if (ORM_DESTRUCTIVE.test(l)) out.push({ line: i + 1, message: "destructive ORM migration operation" });
      });
    }
    const seen = new Set();
    return out.filter((f) => (seen.has(f.line + f.message) ? false : seen.add(f.line + f.message)));
  },
};
