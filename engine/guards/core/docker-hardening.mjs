export default {
  id: "docker-hardening",
  title: "Container image hardening",
  rules: ["SEC-SECRET-03", "SEC-SUPPLY-02", "CTR-01", "CTR-02", "CTR-03", "CTR-04", "CTR-05"],
  severity: "warning",
  include: ["**/Dockerfile*", "**/*.dockerfile", "**/Containerfile*", "**/docker-compose*.y*ml", "**/compose*.y*ml"],
  fix: "Run as a non-root USER, never bake secrets into ENV/ARG/layers (use build secrets or runtime injection), fetch remote files with a checksum, and avoid privileged containers.",
  scan({ file, lines }) {
    const out = [];
    if (/compose/i.test(file) && /\.ya?ml$/.test(file)) {
      lines.forEach((l, i) => {
        if (/^\s*privileged:\s*true\b/.test(l)) out.push({ line: i + 1, message: "privileged container", severity: "error" });
        if (/^\s*network_mode:\s*["']?host\b/.test(l)) out.push({ line: i + 1, message: "host network mode" });
      });
      return out;
    }
    let lastUser = null;
    let lastFrom = 0;
    lines.forEach((l, i) => {
      if (/^\s*FROM\s/i.test(l)) {
        lastFrom = i + 1;
        lastUser = null;
      }
      const user = /^\s*USER\s+(\S+)/i.exec(l);
      if (user) lastUser = user[1];
      if (/^\s*(?:ENV|ARG)\s+\w*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)\w*(?:\s*=\s*|\s+)\S+/i.test(l)) out.push({ line: i + 1, message: "secret baked into the image (ENV/ARG)", severity: "error" });
      if (/^\s*ADD\s+https?:\/\//i.test(l)) out.push({ line: i + 1, message: "ADD from a URL (no integrity check)" });
      if (/^\s*RUN\b.*\bsudo\b/i.test(l)) out.push({ line: i + 1, message: "sudo inside the image build" });
    });
    if (lastFrom && (!lastUser || /^(root|0)(:|$)/.test(lastUser))) out.push({ line: lastFrom, message: "final stage runs as root (no non-root USER)" });
    return out;
  },
};
