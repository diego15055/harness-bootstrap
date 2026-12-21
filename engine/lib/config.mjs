import path from "node:path";
import { HARNESS_DIR, readJson, deepMerge, exists } from "./util.mjs";
import { normalizePath } from "./glob.mjs";

export const TIERS = ["mvp", "commercial", "critical"];

export const ARCHETYPES = [
  "web-frontend", "mobile-app", "desktop-app", "backend-service", "worker", "data-pipeline",
  "ml-model", "infra", "library", "cli", "embedded", "game", "docs",
];

export const ARCHETYPE_GROUPS = {
  ui: ["web-frontend", "mobile-app", "desktop-app"],
  server: ["backend-service", "worker"],
  data: ["data-pipeline", "ml-model"],
};

export const BUILTIN_ALIASES = {
  "@tests": ["**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/test_*.py", "**/tests/**", "**/__tests__/**", "**/test/**", "**/spec/**"],
  "@ci": [".github/workflows/**", ".github/actions/**", ".gitlab-ci.yml", ".gitlab/**", ".circleci/**", "azure-pipelines.yml", "Jenkinsfile", ".buildkite/**", "bitbucket-pipelines.yml"],
  "@deps": ["**/package.json", "**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock", "**/bun.lock*", "**/requirements*.txt", "**/pyproject.toml", "**/poetry.lock", "**/uv.lock", "**/Pipfile*", "**/go.mod", "**/go.sum", "**/Cargo.toml", "**/Cargo.lock", "**/pom.xml", "**/build.gradle*", "**/settings.gradle*", "**/Gemfile*", "**/composer.json", "**/composer.lock", "**/*.csproj", "**/packages.lock.json", "**/pubspec.yaml", "**/Package.swift"],
  "@docs": ["docs/**", "**/*.md", "**/*.mdx"],
  "@iac": ["**/*.tf", "**/*.tfvars", "**/*.hcl", "**/Pulumi*.yaml", "**/cdk.json", "**/*.bicep", "**/k8s/**", "**/kubernetes/**", "**/helm/**", "**/charts/**", "**/kustomization.y*ml", "**/*.k8s.y*ml", "**/serverless.y*ml", "**/template.y*ml"],
  "@migrations": ["**/migrations/**", "**/migration/**", "**/db/migrate/**", "**/alembic/versions/**", "**/flyway/**", "**/liquibase/**", "**/prisma/migrations/**", "**/drizzle/**/*.sql"],
  "@llm": ["**/{ai,llm,llms,genai,gen-ai,prompts,prompt,agents,agent,rag,embeddings,assistant,chat,copilot}/**", "**/*{llm,Llm,LLM,prompt,Prompt,agent,Agent,rag,Rag,embedding,Embedding,completion,Completion,assistant,Assistant}*.*"],
  "@containers": ["**/Dockerfile*", "**/*.dockerfile", "**/Containerfile*", "**/docker-compose*.y*ml", "**/compose*.y*ml"],
};

export const DEFAULT_CONFIG = {
  version: 1,
  project: {
    name: "project",
    summary: "",
    tier: "commercial",
    languages: { code: "en", docs: "en", conversation: "en" },
  },
  components: [],
  aliases: {},
  flags: {},
  rules: { dirs: ["harness/rules"], budgetTokens: 1500 },
  guards: { enabled: null, disabled: [], exclude: [], options: {}, maxFileBytes: 1_000_000 },
  verify: {
    steps: ["check", "guard", "lint", "typecheck", "test", "build"],
    fast: ["check", "guard", "lint", "typecheck"],
    timeoutSec: 1800,
  },
  agents: {
    enabled: ["claude", "codex", "cursor", "copilot", "gemini"],
    entry: "AGENTS.md",
    entryBudgetTokens: 1200,
    scopedRules: true,
  },
  hooks: { injectRules: true, postEditGuards: true, stopGate: "warn" },
  state: { progress: "docs/PROGRESS.md", plans: "docs/plans" },
  policy: { paths: "harness/policy/paths.json", commands: "harness/policy/commands.json" },
};

/**
 * Build the runtime context. `root` is the project root (parent of the harness dir unless
 * overridden with --root or HARNESS_ROOT).
 */
export function loadContext({ root, harnessDir } = {}) {
  const hDir = harnessDir || HARNESS_DIR;
  const projectRoot = path.resolve(root || process.env.HARNESS_ROOT || path.dirname(hDir));
  const configPath = path.join(hDir, "config.json");
  let raw = {};
  const errors = [];
  if (exists(configPath)) {
    try {
      raw = readJson(configPath, {});
    } catch (err) {
      errors.push(err.message);
    }
  } else {
    errors.push(`Missing ${normalizePath(path.relative(projectRoot, configPath))}`);
  }
  const config = deepMerge(DEFAULT_CONFIG, raw);
  errors.push(...validateConfig(config));
  return {
    root: projectRoot,
    harnessDir: hDir,
    harnessRel: normalizePath(path.relative(projectRoot, hDir)) || ".",
    configPath,
    config,
    configErrors: errors,
  };
}

export function validateConfig(config) {
  const errors = [];
  if (!TIERS.includes(config.project?.tier)) errors.push(`project.tier must be one of ${TIERS.join(", ")}`);
  const names = new Set();
  for (const [i, comp] of (config.components || []).entries()) {
    const where = `components[${i}]${comp?.name ? ` (${comp.name})` : ""}`;
    if (!comp || typeof comp !== "object") {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (!comp.name || !/^[a-z0-9][a-z0-9._-]*$/i.test(comp.name)) errors.push(`${where}.name is required (letters, digits, . _ -)`);
    if (names.has(comp.name)) errors.push(`${where}.name is duplicated`);
    names.add(comp.name);
    if (typeof comp.path !== "string" || comp.path.includes("..") || path.isAbsolute(comp.path)) errors.push(`${where}.path must be a relative path inside the repo`);
    if (!ARCHETYPES.includes(comp.archetype)) errors.push(`${where}.archetype must be one of ${ARCHETYPES.join(", ")}`);
    if (comp.layers) {
      const layerNames = new Set(comp.layers.map((l) => l.name));
      for (const layer of comp.layers) {
        if (!layer.name || typeof layer.path !== "string") errors.push(`${where}.layers entries need name and path`);
        for (const dep of layer.mayImport || []) if (!layerNames.has(dep)) errors.push(`${where}.layers.${layer.name}.mayImport references unknown layer "${dep}"`);
      }
    }
  }
  for (const comp of config.components || []) {
    for (const dep of comp.dependsOn || []) if (!names.has(dep)) errors.push(`components.${comp.name}.dependsOn references unknown component "${dep}"`);
  }
  if (!["off", "warn", "block"].includes(config.hooks?.stopGate)) errors.push(`hooks.stopGate must be off, warn or block`);
  for (const [k, v] of Object.entries(config.aliases || {})) {
    if (!k.startsWith("@")) errors.push(`aliases key "${k}" must start with @`);
    if (!Array.isArray(v)) errors.push(`aliases.${k} must be an array of globs`);
  }
  return errors;
}

export function componentGlob(comp) {
  const p = normalizePath(comp.path || ".").replace(/\/+$/, "");
  return p === "" || p === "." ? "**" : `${p}/**`;
}

/** Longest-prefix component that contains the path, or null. */
export function componentFor(relPath, config) {
  const p = normalizePath(relPath);
  let best = null;
  let bestLen = -1;
  for (const comp of config.components || []) {
    const cp = normalizePath(comp.path || ".").replace(/\/+$/, "");
    const isRoot = cp === "" || cp === ".";
    if (isRoot || p === cp || p.startsWith(cp + "/")) {
      const len = isRoot ? 0 : cp.length;
      if (len > bestLen) {
        best = comp;
        bestLen = len;
      }
    }
  }
  return best;
}

/** Expand rule scope items (globs and @aliases) into globs. Unknown aliases are returned in `unknown`. */
export function resolveScope(items, config) {
  const globs = [];
  const unknown = [];
  for (const raw of items || []) {
    const item = raw.trim();
    if (!item) continue;
    if (!item.startsWith("@")) {
      globs.push(item);
      continue;
    }
    if (item === "@all") {
      globs.push("**");
      continue;
    }
    if (item.startsWith("@component:")) {
      const comp = (config.components || []).find((c) => c.name === item.slice(11));
      if (comp) globs.push(componentGlob(comp));
      else unknown.push(item);
      continue;
    }
    const key = item.slice(1);
    if (ARCHETYPE_GROUPS[key] || ARCHETYPES.includes(key)) {
      const archetypes = ARCHETYPE_GROUPS[key] || [key];
      for (const comp of config.components || []) if (archetypes.includes(comp.archetype)) globs.push(componentGlob(comp));
      continue;
    }
    const alias = config.aliases?.[item] || BUILTIN_ALIASES[item];
    if (alias) globs.push(...alias);
    else unknown.push(item);
  }
  return { globs, unknown };
}

/**
 * Evaluate a pack `when` expression against plan/config facts.
 * Syntax: terms joined by `,` (AND); alternatives inside a term joined by `|` (OR).
 * Terms: archetype:<a> | flag:<name> | auth:<kind> | compliance:<id> | stack:<tech> | tier:<t>
 */
export function evalWhen(expr, facts) {
  if (!expr || !String(expr).trim()) return true;
  return String(expr)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .every((term) => term.split("|").map((x) => x.trim()).some((alt) => evalTerm(alt, facts)));
}

function evalTerm(term, facts) {
  const negate = term.startsWith("!");
  const t = negate ? term.slice(1) : term;
  const idx = t.indexOf(":");
  const kind = idx === -1 ? t : t.slice(0, idx);
  const value = idx === -1 ? "" : t.slice(idx + 1).toLowerCase();
  let res = false;
  switch (kind) {
    case "archetype":
      res = facts.archetypes.has(value);
      break;
    case "flag": {
      const key = Object.keys(facts.flags || {}).find((k) => k.toLowerCase() === value);
      const v = key ? facts.flags[key] : undefined;
      res = Array.isArray(v) ? v.length > 0 : Boolean(v) && v !== "none";
      break;
    }
    case "auth":
      res = String(facts.flags?.auth || "none").toLowerCase() === value;
      break;
    case "compliance":
      res = (facts.flags?.compliance || []).map((x) => String(x).toLowerCase()).includes(value);
      break;
    case "stack":
      res = facts.stack.has(value);
      break;
    case "tier":
      res = facts.tier === value;
      break;
    default:
      res = false;
  }
  return negate ? !res : res;
}

export function factsFromConfig(config) {
  const archetypes = new Set((config.components || []).map((c) => c.archetype));
  const stack = new Set((config.components || []).flatMap((c) => (c.stack || []).map((s) => String(s).toLowerCase())));
  for (const s of config.flags?.stack || []) stack.add(String(s).toLowerCase());
  if (config.flags?.sql) stack.add("sql");
  return { archetypes, stack, flags: config.flags || {}, tier: config.project?.tier };
}

export function tierRank(tier) {
  const i = TIERS.indexOf(tier);
  return i === -1 ? 1 : i;
}
