import { stripComments, findAll, isTestFile } from "../../lib/scan.mjs";

const DEFAULT_FIELDS = ["tenant_id", "tenantId", "org_id", "orgId", "organization_id", "organizationId", "account_id", "accountId", "workspace_id", "workspaceId", "company_id", "companyId"];

export default {
  id: "tenant-from-input",
  title: "Tenant identity taken from client input",
  rules: ["SEC-AUTHZ-04", "DB-TENANT-01"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,py,go,java,kt,cs,php,rb}"],
  options: { fields: DEFAULT_FIELDS },
  fix: "Derive the tenant from the authenticated principal (validated token/session claims) on the server. Client-supplied tenant ids may only be compared against it, never trusted.",
  scan({ file, content, lang, options }) {
    if (isTestFile(file)) return [];
    const f = (options.fields || DEFAULT_FIELDS).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const src = `(?:req|request|ctx\\.request|c\\.req|event)`;
    const patterns = [
      new RegExp(`\\b${src}\\.(?:body|query|params|input)\\??\\.(?:${f})\\b`),
      new RegExp(`\\b${src}\\.(?:body|query|params)\\s*\\[\\s*["'](?:${f})["']`),
      new RegExp(`\\{[^}]*\\b(?:${f})\\b[^}]*\\}\\s*=\\s*(?:await\\s+)?${src}\\.(?:body|query|params|json\\(\\))`),
      new RegExp(`\\brequest\\.(?:json|args|form|values|data|GET|POST|query_params|path_params)\\s*(?:\\.get\\(|\\[)\\s*["'](?:${f})["']`),
      new RegExp(`\\b(?:${f})\\s*:\\s*\\w+\\s*=\\s*(?:Query|Body|Path|Header|Form)\\s*\\(`),
      new RegExp(`(?:URL\\.Query\\(\\)\\.Get|FormValue|PostFormValue|Param|Query)\\(\\s*"(?:${f})"\\s*\\)`),
      new RegExp(`@(?:RequestParam|PathVariable|RequestHeader)\\b[^)]*\\)?\\s*\\w+\\s+(?:${f})\\b`),
      new RegExp(`\\bparams\\s*\\[\\s*:(?:${f})\\s*\\]`),
    ];
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const re of patterns) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: "tenant/organization id read from request input" });
      }
    }
    return out;
  },
};
