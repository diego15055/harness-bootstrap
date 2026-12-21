import { findAll } from "../../lib/scan.mjs";

export default {
  id: "csp-unsafe",
  title: "Weak Content-Security-Policy",
  rules: ["SEC-WEB-02", "PCI-03"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,cs,php,rb,html,htm,conf,json,toml,yaml,yml}", "**/_headers", "**/vercel.json", "**/netlify.toml"],
  fix: "Use nonces or hashes for scripts ('strict-dynamic' with a per-request nonce) and remove 'unsafe-inline'/'unsafe-eval' and wildcard script sources.",
  scan({ content }) {
    const out = [];
    for (const m of findAll(content, /\b(?:script-src|default-src)\b[^;"`\n]*?(?:'unsafe-(?:inline|eval)'|\s\*(?=[\s;"'`])|\sdata:|\shttps?:(?=[\s;"'`]))/i)) {
      out.push({ line: m.line, message: `CSP allows ${/unsafe-eval/i.test(m.match) ? "'unsafe-eval'" : /unsafe-inline/i.test(m.match) ? "'unsafe-inline'" : "an over-broad script source"}` });
    }
    return out;
  },
};
