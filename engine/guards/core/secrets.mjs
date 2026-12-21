import { findAll, entropy, isPlaceholder, isTestFile } from "../../lib/scan.mjs";

// High-precision token formats: flagged everywhere, including tests (a real token in a test still leaks).
const TOKENS = [
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, "AWS access key id"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,255}\b/, "GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{60,}\b/, "GitHub fine-grained token"],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/, "GitLab token"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "Slack token"],
  [/https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{16,}/, "Slack webhook URL"],
  [/\b[rs]k_live_[0-9a-zA-Z]{20,}\b/, "Stripe live key"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google API key"],
  [/\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{40,}/, "Anthropic API key"],
  [/\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}/, "OpenAI API key"],
  [/\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}\b/, "OpenAI API key"],
  [/\bnpm_[A-Za-z0-9]{36}\b/, "npm token"],
  [/\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,}/, "PyPI token"],
  [/\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/, "SendGrid key"],
  [/\b(?:AC|SK)[0-9a-f]{32}\b(?=[\s\S]{0,80}(?:twilio|auth))/i, "Twilio credential"],
  [/-----BEGIN (?:RSA |DSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/, "private key"],
  [/\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql|sqlserver):\/\/[^\s:@/'"`]+:([^\s@/'"`]{4,})@([^\s/:'"`]+)/, "credentials in connection string"],
];

const GENERIC = /\b([A-Za-z0-9_]*(?:password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|signing[_-]?key|encryption[_-]?key)[A-Za-z0-9_]*)["']?\s*(?::=|=>|[:=])\s*["'`]([^"'`\s]{8,})["'`]/gi;
const LOCAL_HOSTS = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|db|database|postgres|mysql|mongo|redis|rabbitmq|host\.docker\.internal)$/i;

export default {
  id: "secrets",
  title: "Hardcoded secret",
  redact: true, // findings never carry the line text (it holds the secret)
  rules: ["SEC-SECRET-01", "SEC-SECRET-02", "SEC-LOG-01", "FE-SEC-02", "IAC-02", "CI-06", "CTR-04", "K8S-05", "DATA-08", "MOB-03", "MOB-13", "CLI-08", "EMB-10", "AI-LLM-03"],
  severity: "error",
  include: ["**/*"],
  exclude: ["**/*.{png,jpg,jpeg,gif,webp,ico,pdf,zip,gz,woff,woff2,ttf,eot,mp4,mp3}", "**/*.lock", "**/*.snap"],
  fix: "Remove the value, rotate the credential (it is compromised once committed), and read it from the environment or a secret manager. Document the variable name in .env.example.",
  scan({ file, content }) {
    const out = [];
    const seen = new Set();
    const add = (line, message) => {
      if (seen.has(line)) return;
      seen.add(line);
      out.push({ line, message });
    };
    for (const [re, label] of TOKENS) {
      for (const m of findAll(content, re)) {
        if (label === "credentials in connection string") {
          const [, pwd, host] = m.groups;
          if (isPlaceholder(pwd) || LOCAL_HOSTS.test(host) || /^\$|^\{|%/.test(pwd)) continue;
        }
        add(m.line, `${label} committed in source`);
      }
    }
    if (!isTestFile(file) && !/\.(md|mdx|txt|rst)$/i.test(file)) {
      for (const m of findAll(content, GENERIC)) {
        const value = m.groups[2];
        if (isPlaceholder(value) || entropy(value) < 3.2 || /^[a-z]+(?:[._-][a-z]+)*$/i.test(value)) continue;
        if (/\b(?:env|getenv|environ|config|settings|secrets)\b/i.test(m.match) && /[.\[(]/.test(value)) continue;
        add(m.line, `possible hardcoded secret in "${m.groups[1]}"`);
      }
    }
    return out;
  },
};
