// Repository-level: secret-bearing files must never be tracked.
const SENSITIVE = [
  [/(^|\/)\.env(\.[\w.-]+)?$/, "environment file"],
  [/(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)$/, "SSH private key"],
  [/\.(pem|key|p12|pfx|jks|keystore|ppk)$/i, "private key / keystore"],
  [/(^|\/)(credentials|service[-_]?account[\w-]*|gcp[-_]key[\w-]*)\.json$/i, "cloud credential file"],
  [/\.tfstate(\.backup)?$/, "Terraform state (contains secrets)"],
  [/(^|\/)\.(npmrc|pypirc|netrc|git-credentials)$/, "registry/credential config"],
  [/(^|\/)\.docker\/config\.json$/, "docker credentials"],
];
const ALLOWED = /\.(example|sample|template|dist|defaults)$|(^|\/)\.env\.(example|sample|template|dist)(\.[\w-]+)?$|\.pub$|(^|\/)(test|tests|fixtures|testdata|__fixtures__)\//;

export default {
  id: "env-files",
  title: "Secret-bearing file in the repository",
  rules: ["SEC-SECRET-01", "FE-SEC-02", "DATA-08"],
  severity: "error",
  fix: "Remove the file from git (`git rm --cached <file>`), add it to .gitignore, rotate anything it contained, and commit only a placeholder template (e.g. .env.example).",
  scanProject({ files, read }) {
    const out = [];
    for (const f of files) {
      if (ALLOWED.test(f)) continue;
      const hit = SENSITIVE.find(([re]) => re.test(f));
      if (!hit) continue;
      if (/\.npmrc$/.test(f)) {
        const text = read(f) || "";
        if (!/_auth(Token)?\s*=\s*(?!\$\{)\S/.test(text)) continue;
      }
      if (/\.key$/i.test(f)) {
        const text = read(f) || "";
        if (text && !/PRIVATE KEY/.test(text)) continue;
      }
      out.push({ file: f, line: 0, message: `${hit[1]} is tracked: ${f}` });
    }
    return out;
  },
};
