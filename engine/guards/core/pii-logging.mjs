import { stripComments, blankStrings, isTestFile } from "../../lib/scan.mjs";

const LOG_CALL = /\b(?:console\.(?:log|info|warn|error|debug|trace)|(?:logger|log|logging|slog|winston|pino|bunyan|zap|logrus|Log|LOG|_logger|this\.logger|self\.logger|self\.log)\.(?:\w+)|print|println|printf|fmt\.Print(?:f|ln)?|System\.(?:out|err)\.print(?:ln|f)?|puts|error_log|var_dump)\s*\(/;
const SENSITIVE = /\b(?:password|passwd|pwd|secret|token|access_?token|refresh_?token|id_?token|authorization|auth_?header|cookie|session_?id|api_?key|private_?key|ssn|cpf|cnpj|rg|nin|passport|credit_?card|card_?number|pan|cvv|cvc|iban|email|e_?mail|phone|phone_?number|mobile|birth_?date|date_?of_?birth|dob|address|ip_?address|health|diagnosis|req\.body|request\.body|request\.json|req\.headers|request\.headers)\b/i;

export default {
  id: "pii-logging",
  title: "Sensitive data passed to a log call",
  rules: ["SEC-LOG-01", "OBS-01", "DATA-05", "MOB-02", "AI-LLM-04", "PCI-02"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,cs,php,rb}"],
  fix: "Log opaque identifiers (user_id, request_id) and outcomes, never credentials, tokens, personal data or whole request bodies/headers. Use the logger's redaction config for fields that must be present.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const out = [];
    stripComments(content, lang)
      .split("\n")
      .forEach((line, i) => {
        if (!LOG_CALL.test(line)) return;
        const code = blankStrings(line.slice(line.search(LOG_CALL)));
        const m = SENSITIVE.exec(code);
        if (m) out.push({ line: i + 1, message: `log call includes "${m[0]}"` });
      });
    return out;
  },
};
