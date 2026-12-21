import { c } from "./util.mjs";

export function guardSummary(findings, fixed, meta) {
  const isNew = (f) => f.status === "new";
  return {
    scannedFiles: meta.files,
    guards: meta.guards,
    newErrors: findings.filter((f) => isNew(f) && f.severity === "error").length,
    newWarnings: findings.filter((f) => isNew(f) && f.severity === "warning").length,
    baselined: findings.filter((f) => f.status === "baselined").length,
    fixed: fixed.reduce((s, e) => s + e.remaining, 0),
  };
}

export function renderGuardText(findings, fixed, summary, { showBaselined = false, crashes = [], limit = 200 } = {}) {
  const lines = [];
  const shown = findings.filter((f) => showBaselined || f.status === "new");
  for (const f of shown.slice(0, limit)) {
    const icon = f.severity === "error" ? c.red("✖") : c.yellow("⚠");
    const loc = f.line ? `${f.file}:${f.line}` : f.file || "(project)";
    const tag = f.status === "baselined" ? c.dim(" [baselined]") : "";
    lines.push(`${icon} ${c.bold(loc)}  ${c.dim(f.guard)}  ${f.message}${tag}`);
    if (f.fix) lines.push(`   ${c.blue("→ fix:")} ${f.fix}${f.rules.length ? c.dim(`  [${f.rules.join(", ")}]`) : ""}`);
  }
  if (shown.length > limit) lines.push(c.dim(`… ${shown.length - limit} more (use --format json)`));
  for (const cr of crashes) lines.push(`${c.red("✖")} guard ${cr.guard} crashed on ${cr.file}: ${cr.message}`);
  if (summary.fixed > 0) lines.push(c.green(`✔ ${summary.fixed} baselined finding(s) no longer present — shrink the baseline: harness guard --update-baseline`));
  const status = summary.newErrors > 0 ? c.red("FAIL") : c.green("PASS");
  lines.push(
    `${status} guard — ${summary.newErrors} new error(s), ${summary.newWarnings} new warning(s), ${summary.baselined} baselined · ${summary.scannedFiles} files · ${summary.guards} guards`,
  );
  return lines.join("\n");
}

export function renderSarif(findings, guards, version) {
  const ruleIds = [...new Set(findings.map((f) => f.guard))];
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "harness",
            version,
            informationUri: "https://github.com/",
            rules: ruleIds.map((id) => {
              const g = guards.get(id) || {};
              return {
                id,
                name: id,
                shortDescription: { text: g.title || id },
                fullDescription: { text: g.description || g.title || id },
                help: { text: g.fix || "" },
                properties: { tags: g.rules || [] },
              };
            }),
          },
        },
        results: findings.map((f) => ({
          ruleId: f.guard,
          level: f.severity === "error" ? "error" : "warning",
          message: { text: f.fix ? `${f.message} — fix: ${f.fix}` : f.message },
          baselineState: f.status === "baselined" ? "unchanged" : "new",
          partialFingerprints: { harness: f.fingerprint },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file || "." },
                ...(f.line ? { region: { startLine: f.line } } : {}),
              },
            },
          ],
        })),
      },
    ],
  };
}
