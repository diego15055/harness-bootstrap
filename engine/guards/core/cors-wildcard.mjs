import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const WILDCARD = [
  /Access-Control-Allow-Origin["']?\s*[,:=]\s*["']\*["']/i,
  /\borigin\s*:\s*(?:["']\*["']|true\b)/,
  /\ballow_origins\s*=\s*\[\s*["']\*["']\s*\]/,
  /\bCORS_(?:ALLOW_ALL_ORIGINS|ORIGIN_ALLOW_ALL)\s*=\s*True/,
  /\bAllowAllOrigins\s*:\s*true|AllowOrigins\s*:\s*\[\]string\{\s*"\*"\s*\}|AllowedOrigins\(\s*"\*"\s*\)|allowedOrigins\s*\(\s*"\*"\s*\)|\.AllowAnyOrigin\(\)/,
  /\bcors\(\s*\)/,
];
const CREDENTIALS = /\b(?:credentials\s*:\s*true|allow_credentials\s*=\s*True|AllowCredentials\s*:\s*true|allowCredentials\s*\(\s*true|\.AllowCredentials\(\)|Access-Control-Allow-Credentials["']?\s*[,:=]\s*["']?true|CORS_ALLOW_CREDENTIALS\s*=\s*True)/i;

export default {
  id: "cors-wildcard",
  title: "Wildcard CORS",
  rules: ["SEC-WEB-05"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,cs,php,rb}", "**/*.{conf,yaml,yml}"],
  fix: "Allow an explicit list of trusted origins from configuration. Never combine a wildcard or reflected origin with credentials.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const clean = stripComments(content, lang);
    const withCreds = CREDENTIALS.test(clean);
    const out = [];
    const seen = new Set();
    for (const re of WILDCARD) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push(withCreds ? { line: m.line, message: "wildcard/reflected CORS origin together with credentials", severity: "error" } : { line: m.line, message: "wildcard CORS origin" });
      }
    }
    return out;
  },
};
