import { stripComments, findAll } from "../../lib/scan.mjs";

const MONEY = "(?:price|amount|balance|total|subtotal|cost|fee|fees|salary|wage|tax|vat|discount|credit|debit|payment|payout|refund|revenue|charge|invoice_?total|grand_?total|money|valor|preco|saldo|montante)\\w*";
const PATTERNS = [
  [new RegExp(`\\b${MONEY}["\`]?\\s+(?:FLOAT\\d?|REAL|DOUBLE(?:\\s+PRECISION)?|MONEY)\\b`, "i"), "SQL column"],
  [new RegExp(`\\b${MONEY}\\s+Float\\b`, "i"), "Prisma field"],
  [new RegExp(`\\b${MONEY}\\s*=\\s*(?:models\\.FloatField|Column\\(\\s*(?:sa\\.)?Float|mapped_column\\(\\s*(?:sa\\.)?Float|fields\\.Float)`, "i"), "ORM field"],
  [new RegExp(`\\b${MONEY}\\s*:\\s*(?:float|Optional\\[float\\]|float\\s*\\|)`, "i"), "Python annotation"],
  [new RegExp(`\\b(?:double|float|Double|Float)\\s+${MONEY}\\b`), "Java/Kotlin/C# field"],
  [new RegExp(`\\b${MONEY}\\s+\\*?float(?:32|64)\\b`, "i"), "Go field"],
  [new RegExp(`@Column\\([^)]*type\\s*:\\s*["'](?:float|double|real)["'][^)]*\\)\\s*\\n?\\s*${MONEY}`, "i"), "TypeORM column"],
  [new RegExp(`\\b${MONEY}\\s*:\\s*(?:real|doublePrecision|float)\\s*\\(`, "i"), "Drizzle column"],
];

export default {
  id: "float-money",
  title: "Money stored in floating point",
  rules: ["MONEY-01"],
  severity: "error",
  include: ["**/*.{sql,prisma,py,java,kt,cs,go,ts,js,mjs}"],
  fix: "Store integer minor units (amount_cents BIGINT) plus an ISO 4217 currency, or a fixed NUMERIC(p,s)/Decimal type; round explicitly with a documented mode.",
  scan({ content, lang }) {
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const [re, kind] of PATTERNS) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: `monetary ${kind} uses floating point` });
      }
    }
    return out;
  },
};
