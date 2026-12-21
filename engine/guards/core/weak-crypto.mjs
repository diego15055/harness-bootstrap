import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const PATTERNS = [
  [/\bcreateHash\s*\(\s*["'](?:md5|md4|sha1)["']/i, "MD5/SHA-1 hash", "warning"],
  [/\bhashlib\.(?:md5|sha1)\s*\((?![^)]*usedforsecurity\s*=\s*False)/, "MD5/SHA-1 hash", "warning"],
  [/MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)"/i, "MD5/SHA-1 hash", "warning"],
  [/\b(?:md5|sha1)\.(?:New|Sum)\b/, "MD5/SHA-1 hash", "warning"],
  [/\bcreateCipher\s*\(/, "crypto.createCipher is deprecated (no IV)", "error"],
  [/\b(?:des|des-ede3?|rc4|rc2|blowfish|bf)(?:-\w+)?["']/i, "broken cipher (DES/3DES/RC4/Blowfish)", "error"],
  [/AES\/ECB|["']aes-\d+-ecb["']|MODE_ECB/i, "ECB mode leaks plaintext structure", "error"],
  [/\b(?:token|secret|password|passwd|nonce|salt|otp|apikey|api_key|session_?id|reset_?code|verification_?code)\w*\s*[:=][^;\n]*\bMath\.random\s*\(/i, "Math.random() is not cryptographically secure", "error"],
  [/\b(?:token|secret|password|nonce|salt|otp|session_?id)\w*\s*=\s*[^\n]*\brandom\.(?:random|randint|choice|choices)\s*\(/i, "random module is not cryptographically secure (use secrets)", "error"],
  [/\balgorithms?\s*[:=]\s*\[?\s*["']none["']/i, "JWT alg 'none'", "error"],
  [/\bbcrypt\b[^\n]*\b(?:rounds|cost|saltRounds)\s*[:=]\s*(?:[1-9])\b(?!\d)/i, "bcrypt cost below 10", "warning"],
];

export default {
  id: "weak-crypto",
  title: "Weak or misused cryptography",
  rules: ["SEC-AUTHN-01", "SEC-CRYPTO-01", "MOB-03"],
  severity: "warning",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,py,go,java,kt,cs,php,rb}"],
  fix: "Use vetted primitives: SHA-256+/HMAC for integrity, Argon2id/scrypt/bcrypt for passwords, AES-GCM or ChaCha20-Poly1305 for encryption, crypto.randomUUID/getRandomValues/secrets for tokens. Non-security checksums may be suppressed with a reason.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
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
