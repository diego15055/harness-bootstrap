import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const PATTERNS = [
  [/\brejectUnauthorized\s*:\s*false\b/, "Node TLS verification disabled"],
  [/\bNODE_TLS_REJECT_UNAUTHORIZED\s*[=:]\s*["']?0\b/, "NODE_TLS_REJECT_UNAUTHORIZED=0 disables TLS verification process-wide"],
  [/\bverify\s*=\s*False\b/, "requests/httpx verify=False"],
  [/\bssl\._create_unverified_context\b|\bCERT_NONE\b|\bcheck_hostname\s*=\s*False\b/, "Python TLS verification disabled"],
  [/\bInsecureSkipVerify\s*:\s*true\b/, "Go InsecureSkipVerify"],
  [/CURLOPT_SSL_VERIFY(?:PEER|HOST)\s*,\s*(?:false|0)\b/, "cURL TLS verification disabled"],
  [/\bcurl\b[^\n]*\s(?:-k|--insecure)\b/, "curl --insecure"],
  [/\bwget\b[^\n]*--no-check-certificate\b/, "wget --no-check-certificate"],
  [/\b(?:TrustAllCerts|trustAllCerts|ALLOW_ALL_HOSTNAME_VERIFIER|NoopHostnameVerifier|InsecureTrustManagerFactory)\b/, "Java trust-all TLS"],
  [/ServerCertificateValidationCallback\s*=[^;]*\btrue\b|DangerousAcceptAnyServerCertificateValidator/, ".NET certificate validation bypassed"],
  [/^\s*strict-ssl\s*=\s*false\b/m, "npm strict-ssl=false"],
  [/\bsslmode\s*=\s*disable\b(?![^\n]*(?:localhost|127\.0\.0\.1))/, "database TLS disabled (sslmode=disable)"],
];

export default {
  id: "tls-verify-off",
  title: "TLS certificate verification disabled",
  rules: ["SEC-CRYPTO-03", "MOB-05"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,cs,php,rb,sh,bash,yml,yaml,env,ini,toml}", "**/.npmrc", "**/Dockerfile*"],
  fix: "Keep verification on. Trust a private CA by adding it to the trust store (NODE_EXTRA_CA_CERTS, REQUESTS_CA_BUNDLE, a custom RootCAs pool) instead of disabling checks.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const [re, msg] of PATTERNS) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg });
      }
    }
    return out;
  },
};
