import { stripComments, findAll, lineIndex, lineAt } from "../../lib/scan.mjs";

const ADMIN_PORTS = new Set([22, 23, 3389, 5432, 3306, 1433, 1521, 27017, 6379, 9200, 5601, 11211, 2375, 2376, 5984, 9042, 8500, 2379]);

const TF = [
  [/\bacl\s*=\s*"public-read(?:-write)?"/, "public bucket ACL"],
  [/\bpublicly_accessible\s*=\s*true\b/, "database publicly accessible"],
  [/\b(?:storage_)?encrypted\s*=\s*false\b/, "encryption at rest disabled"],
  [/\b(?:block_public_acls|block_public_policy|ignore_public_acls|restrict_public_buckets)\s*=\s*false\b/, "S3 public access block disabled"],
  [/"Principal"\s*:\s*"\*"|principals\s*\{[^}]*identifiers\s*=\s*\[\s*"\*"\s*\]/, "IAM policy with wildcard principal"],
  [/"Action"\s*:\s*"\*"|\bactions\s*=\s*\[\s*"\*"\s*\]/, "IAM policy allows every action"],
  [/\bhttp_tokens\s*=\s*"optional"/, "EC2 IMDSv1 enabled"],
  [/\bdeletion_protection\s*=\s*false\b/, "deletion protection disabled", "warning"],
];
const K8S = [
  [/^\s*privileged:\s*true\b/m, "privileged container"],
  [/^\s*host(?:Network|PID|IPC):\s*true\b/m, "host namespace shared with the pod"],
  [/^\s*allowPrivilegeEscalation:\s*true\b/m, "privilege escalation allowed"],
  [/^\s*runAsUser:\s*0\b/m, "container runs as root (uid 0)"],
  [/^\s*runAsNonRoot:\s*false\b/m, "runAsNonRoot disabled"],
  [/^\s*-\s*(?:SYS_ADMIN|NET_ADMIN|ALL)\s*$/m, "dangerous Linux capability added", "warning"],
  [/^\s*hostPath:\s*$/m, "hostPath volume", "warning"],
];

export default {
  id: "iac-exposure",
  title: "Infrastructure exposed or unprotected",
  rules: ["SEC-SECRET-03", "SEC-CRYPTO-03", "SEC-CRYPTO-04", "SEC-LOG-03", "IAC-04", "IAC-05", "IAC-06", "IAC-11", "PRIV-06", "SOC2-02", "AUDIT-02"],
  severity: "error",
  include: ["**/*.tf", "**/*.tf.json", "**/*.y*ml", "**/*.json", "**/*.bicep"],
  exclude: ["**/package.json", "**/package-lock.json", "**/tsconfig*.json", ".github/**", "**/docker-compose*.y*ml", "**/compose*.y*ml", "**/*.lock"],
  fix: "Restrict ingress to known CIDRs or a bastion/VPN, keep storage private and encrypted, scope IAM to specific actions/resources, and run workloads as non-root without host access.",
  scan({ file, content }) {
    const isTf = /\.(tf|tf\.json)$/.test(file);
    const isK8s = /^\s*apiVersion:/m.test(content) && /^\s*kind:/m.test(content);
    const isCfn = /AWSTemplateFormatVersion|"Resources"\s*:|^Resources:/m.test(content);
    if (!isTf && !isK8s && !isCfn) return [];
    const clean = isTf ? stripComments(content, "tf") : stripComments(content, "hash");
    const out = [];
    const add = (line, message, severity) => out.push({ line, message, ...(severity ? { severity } : {}) });
    if (isTf || isCfn) {
      for (const [re, msg, sev] of TF) for (const m of findAll(clean, re)) add(m.line, msg, sev);
      const starts = lineIndex(clean);
      for (const blk of clean.matchAll(/\b(?:ingress|security_rule|aws_vpc_security_group_ingress_rule)\b[^{]*\{([\s\S]*?)\n\s*\}/g)) {
        const body = blk[1];
        if (!/0\.0\.0\.0\/0|::\/0|"\*"/.test(body)) continue;
        const from = Number((/from_port\s*=\s*(\d+)/.exec(body) || /destination_port_range\s*=\s*"(\d+)"/.exec(body) || [])[1]);
        const to = Number((/to_port\s*=\s*(\d+)/.exec(body) || [])[1] || from);
        const exposed = [...ADMIN_PORTS].some((p) => p >= from && p <= to) || (from === 0 && to === 0) || (from === 0 && to === 65535);
        if (exposed) add(lineAt(starts, blk.index), `admin/data port ${from}${to !== from ? `-${to}` : ""} open to the internet`);
      }
      for (const m of findAll(clean, /"CidrIp"\s*:\s*"0\.0\.0\.0\/0"[\s\S]{0,200}?"FromPort"\s*:\s*(\d+)|"FromPort"\s*:\s*(\d+)[\s\S]{0,200}?"CidrIp"\s*:\s*"0\.0\.0\.0\/0"/)) {
        const port = Number(m.groups[1] || m.groups[2]);
        if (ADMIN_PORTS.has(port)) add(m.line, `admin/data port ${port} open to the internet`);
      }
    }
    if (isK8s) for (const [re, msg, sev] of K8S) for (const m of findAll(clean, re)) add(m.line, msg, sev);
    return out;
  },
};
