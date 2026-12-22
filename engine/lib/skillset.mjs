// Skillset — the project's record of adopted third-party skills (harness/skillset.json).
// skills-lock.json (written by the `skills` CLI) says what was installed: source, commit, hash. The
// skillset says why, for which part of the project, with what authority, and which exact content a
// person agreed to. Everything here is offline: the engine verifies skills, it never fetches them.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { readText, readJson, writeJson, isDir, exists, today, isBootstrapSkill } from "./util.mjs";
import { matchAny, normalizePath } from "./glob.mjs";
import { resolveScope } from "./config.mjs";
import { parseFrontmatter } from "./skills.mjs";
import { AGENTS } from "./agents.mjs";

/** The one copy the CLI installs (`-a universal`); `harness sync` mirrors it for agents that read elsewhere. */
export const SKILL_STORE = ".agents/skills";
const MIRRORS = [...new Set(Object.values(AGENTS).flatMap((a) => a.skills || []))].filter((d) => d !== SKILL_STORE);
export const ROLES = ["visual-direction", "ui-kit", "framework", "language", "architecture", "data", "testing", "accessibility", "performance", "security", "domain", "workflow"];
/** Only rules about taste may give way to a skill. Security, data, access and integrity rules never do. */
export const YIELD_TAG = "craft";
/** More skills than this for one component tends to lower results: they compete and contradict. */
export const MAX_PER_COMPONENT = 3;
// Third-party text goes to a terminal and to the agent: what cannot be seen is written out
const UNSEEN = /[\p{Cc}\p{Cf}\p{DI}\p{Zl}\p{Zp}]/gu;
const plain = (s) => String(s).replace(UNSEEN, (ch) => `\\u{${ch.codePointAt(0).toString(16)}}`);
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

export function skillsetPath(ctx) {
  return path.join(ctx.harnessDir, "skillset.json");
}

export function storeDir(ctx, name) {
  return path.join(ctx.root, SKILL_STORE, name);
}

// ------------------------------------------------------------------ hash

const SKIP_FILES = new Set(["metadata.json"]);
const SKIP_DIRS = new Set([".git", "__pycache__", "__pypackages__"]);

/**
 * Files of a skill as the CLI hashes them. `links` are symlinks and `skipped` is what the hash leaves out
 * (the CLI does not install those either): neither is covered by the review, so an adopted skill has none.
 */
export function skillFiles(dir) {
  const files = [];
  const links = [];
  const skipped = [];
  const walkDir = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix + e.name;
      if (e.isSymbolicLink()) links.push(rel);
      else if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) skipped.push(`${rel}/`);
        else walkDir(path.join(d, e.name), `${rel}/`);
      } else if (e.isFile() && !SKIP_FILES.has(e.name)) files.push(rel);
      else skipped.push(rel);
    }
  };
  if (isDir(dir)) walkDir(dir, "");
  return { files, links, skipped };
}

/** Content that no hash can vouch for. Unlike a scan finding, nobody can accept it. */
function uncovered(dir) {
  const { links, skipped } = skillFiles(dir);
  if (links.length) return `contains symbolic links (${plain(links.slice(0, 3).join(", "))}): install it with --copy`;
  if (skipped.length) return `contains files the content hash does not cover (${plain(skipped.slice(0, 3).join(", "))}): remove them`;
  return null;
}

/**
 * `computedHash` of skills-lock.json version 2: SHA-256 over the files sorted by path bytes, each as
 * `path NUL length NUL content`, with CRLF read as LF in text files.
 */
export function skillHash(dir, { only } = {}) {
  const files = only ? [only] : skillFiles(dir).files;
  const h = createHash("sha256");
  for (const p of files.map((f) => Buffer.from(f, "utf8")).sort(Buffer.compare)) {
    let content = fs.readFileSync(path.join(dir, p.toString("utf8")));
    if (!content.includes(0) && content.includes("\r\n")) content = Buffer.from(content.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
    h.update(p).update("\0").update(String(content.length)).update("\0").update(content);
  }
  return h.digest("hex");
}

// ------------------------------------------------------------------ load

const cache = new Map();

/** The skillset as written: `{ exists, lock, skills: [{ name, … }], declined, error }`. Never throws. */
export function loadSkillset(ctx) {
  const file = skillsetPath(ctx);
  let stamp = null;
  try {
    const st = fs.statSync(file);
    stamp = `${st.mtimeMs}:${st.size}`;
  } catch {
    return { exists: false, lock: "skills-lock.json", skills: [], declined: {}, error: null };
  }
  const hit = cache.get(file);
  if (hit && hit.stamp === stamp) return hit.value;
  let value;
  try {
    const json = readJson(file);
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("must be a JSON object");
    const skills = Object.entries(json.skills || {}).map(([name, e]) => ({ appliesTo: [], yields: [], ...(e && typeof e === "object" ? e : {}), name }));
    for (const s of skills) for (const k of ["appliesTo", "yields"]) s[k] = [].concat(s[k] || []).map(String);
    value = { exists: true, version: json.version, lock: json.lock || "skills-lock.json", skills, declined: json.declined || {}, error: null };
  } catch (err) {
    value = { exists: true, lock: "skills-lock.json", skills: [], declined: {}, error: err.message };
  }
  cache.set(file, { stamp, value });
  return value;
}

function readLock(ctx, set) {
  const file = path.resolve(ctx.root, set.lock);
  if (!exists(file)) return { missing: true, skills: {} };
  try {
    const json = readJson(file) || {};
    return { version: json.version, skills: json.skills && typeof json.skills === "object" ? json.skills : {} };
  } catch (err) {
    return { error: err.message, skills: {} };
  }
}

/** Is the content on disk what was approved? Returns the problem, or null. */
export function integrityProblem(ctx, skill) {
  const dir = storeDir(ctx, skill.name);
  if (!NAME_RE.test(skill.name)) return "invalid skill name";
  if (!exists(path.join(dir, "SKILL.md"))) return `not installed at ${SKILL_STORE}/${skill.name}/ — restore it from git, or reinstall the commit recorded in the lock`;
  const loose = uncovered(dir);
  if (loose) return loose;
  if (!HASH_RE.test(skill.reviewed?.hash || "")) return "reviewed.hash is missing: scan it, ask the user, then `harness skills adopt`";
  if (skillHash(dir) !== skill.reviewed.hash) return "content differs from what was reviewed. Restore it from git; if the change is wanted, scan it, show the user the diff and adopt it again";
  return null;
}

/** Adopted skills whose content is exactly what was reviewed (only these are mirrored to other agents). */
export function verifiedSkills(ctx) {
  return loadSkillset(ctx).skills.filter((s) => !integrityProblem(ctx, s)).map((s) => ({ ...s, dir: storeDir(ctx, s.name) }));
}

// ------------------------------------------------------------------ where a skill applies

/** Components an entry covers, by its resolved globs. */
export function componentsOf(entry, config) {
  const { globs } = resolveScope(entry.appliesTo, config);
  return (config.components || []).filter((c) => globs.some((g) => g === "**" || g.startsWith("**/") || c.path === "." || g === c.path || g.startsWith(`${c.path}/`))).map((c) => c.name);
}

/** Adopted skills that apply to any of these repo-relative paths; `problem` says why one must not be loaded. */
export function skillsForPaths(ctx, rels) {
  const paths = rels.map(normalizePath);
  return loadSkillset(ctx).skills.filter((s) => {
    const { globs } = resolveScope(s.appliesTo, ctx.config);
    return globs.length && paths.some((p) => matchAny(p, globs));
  }).map((s) => ({ ...s, problem: integrityProblem(ctx, s) }));
}

const idPattern = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

/** Mark on each rule the skills it gives way to (`rule.yieldsTo`), for display next to the rule. */
export function annotateYields(rules, ctx) {
  for (const s of verifiedSkills(ctx)) {
    for (const p of s.yields) {
      const re = idPattern(p);
      for (const r of rules) if (re.test(r.id) && (r.tags || []).includes(YIELD_TAG)) r.yieldsTo = [...new Set([...(r.yieldsTo || []), s.name])];
    }
  }
  return rules;
}

const reviewedCache = new WeakMap();
/**
 * Is this exact file part of a skill that was reviewed? Third-party text pinned by hash is not code this
 * project writes, so guards leave it alone. Anything else in those folders, or a copy that differs, is.
 */
export function isAdoptedSkillFile(ctx, file) {
  const dir = [SKILL_STORE, ...MIRRORS].find((d) => file.startsWith(`${d}/`));
  if (!dir) return false;
  let reviewed = reviewedCache.get(ctx);
  if (!reviewed) reviewedCache.set(ctx, (reviewed = new Map(verifiedSkills(ctx).map((s) => [s.name, new Set(skillFiles(s.dir).files)]))));
  const [name, ...rest] = file.slice(dir.length + 1).split("/");
  const rel = rest.join("/");
  if (!reviewed.get(name)?.has(rel)) return false;
  if (dir === SKILL_STORE) return true;
  try {
    return fs.readFileSync(path.join(ctx.root, file)).equals(fs.readFileSync(path.join(storeDir(ctx, name), rel)));
  } catch {
    return false; // deleted or unreadable
  }
}

// ------------------------------------------------------------------ check

/** Validate the skillset, its lock and the content on disk. Returns { errors, warnings } of {file, message}. */
export function checkSkillset(ctx, rules = [], ownSkills = []) {
  const errors = [];
  const warnings = [];
  const file = normalizePath(path.relative(ctx.root, skillsetPath(ctx)));
  const err = (message, f = file) => errors.push({ file: f, message: plain(message) });
  const warn = (message, f = file) => warnings.push({ file: f, message: plain(message) });
  const set = loadSkillset(ctx);
  const lock = readLock(ctx, set);
  if (set.error) err(`unreadable: ${set.error}`);
  if (set.exists && !set.error && set.version !== 1) err(`version must be 1 (found ${JSON.stringify(set.version)})`);
  if (lock.error) err(`unreadable: ${lock.error}`, set.lock);
  const own = new Set(ownSkills);

  for (const s of set.skills) {
    const at = `skill "${s.name}"`;
    if (!ROLES.includes(s.role)) err(`${at}: role must be one of ${ROLES.join(", ")}`);
    for (const k of ["why", "loadWhen"]) if (!String(s[k] || "").trim()) err(`${at}: "${k}" is required`);
    if (!s.appliesTo.length) err(`${at}: "appliesTo" is required (e.g. ["@component:web"])`);
    for (const u of resolveScope(s.appliesTo, ctx.config).unknown) err(`${at}: unknown scope "${u}" in appliesTo`);
    for (const p of s.yields) {
      const hits = rules.filter((r) => idPattern(p).test(r.id));
      if (!hits.length) warn(`${at}: yields "${p}" matches no installed rule`);
      const firm = hits.filter((r) => !(r.tags || []).includes(YIELD_TAG));
      if (firm.length) err(`${at}: yields "${p}" covers ${firm.slice(0, 4).map((r) => r.id).join(", ")}: only rules tagged "${YIELD_TAG}" (taste) may give way to a skill`);
    }
    if (own.has(s.name)) err(`${at}: same name as a project skill in ${ctx.harnessRel}/skills/. Reinstall it with --rename`);
    if (set.declined[s.name]) err(`${at}: both adopted and declined`);
    if (!s.reviewed?.by || !s.reviewed?.at) err(`${at}: reviewed.by and reviewed.at are required (who agreed, and when)`);
    const problem = integrityProblem(ctx, s);
    if (problem) err(`${at}: ${problem}`, `${SKILL_STORE}/${s.name}`);
    else {
      // `harness sync` keeps the copies equal; it does not touch what somebody put next to them
      const reviewed = new Set(skillFiles(storeDir(ctx, s.name)).files);
      for (const dir of MIRRORS) {
        const { files, links, skipped } = skillFiles(path.join(ctx.root, dir, s.name));
        const extra = [...files.filter((f) => !reviewed.has(f)), ...links, ...skipped];
        if (extra.length) err(`${at}: files that are not in the reviewed skill (${extra.slice(0, 3).join(", ")}${extra.length > 3 ? " …" : ""}): remove them`, `${dir}/${s.name}`);
      }
    }
    const l = lock.skills[s.name];
    if (lock.missing) continue;
    if (!l) warn(`${at}: not in ${set.lock}, so \`skills check\` cannot report updates for it`);
    else {
      if (s.reviewed?.commit && l.commit && l.commit !== s.reviewed.commit) err(`${at}: ${set.lock} moved to ${l.commit.slice(0, 12)}, but ${s.reviewed.commit.slice(0, 12)} was reviewed`, set.lock);
      if (!problem && l.computedHash && l.computedHash !== skillHash(storeDir(ctx, s.name), l.computedHashScope === "skill-file" ? { only: "SKILL.md" } : {})) err(`${at}: computedHash does not match the installed files`, set.lock);
    }
  }
  if (lock.missing && set.skills.length) warn(`${set.lock} is missing: commit it so the source of each skill stays known`);

  // one skill per role and component: two sources of the same advice contradict each other
  const taken = new Map();
  const perComponent = new Map();
  for (const s of set.skills) {
    for (const comp of componentsOf(s, ctx.config)) {
      const key = `${comp}|${s.role}`;
      if (taken.has(key)) err(`"${taken.get(key)}" and "${s.name}" both have the role ${s.role} in ${comp}: keep one`);
      else taken.set(key, s.name);
      perComponent.set(comp, (perComponent.get(comp) || 0) + 1);
    }
  }
  for (const [comp, n] of perComponent) if (n > MAX_PER_COMPONENT) warn(`${n} skills apply to ${comp}: more than ${MAX_PER_COMPONENT} compete for attention. Keep the ones that change the result`);

  // installed next to the adopted ones, but nobody recorded a decision
  const adopted = new Set(set.skills.map((s) => s.name));
  const locked = Object.keys(lock.skills).filter((n) => !adopted.has(n));
  const say = set.exists ? err : warn;
  if (locked.length) say(`installed but not adopted: ${locked.slice(0, 6).join(", ")}${locked.length > 6 ? " …" : ""}. Review with \`harness skills scan <name>\`, then \`harness skills adopt\` or remove`, set.lock);
  const store = path.join(ctx.root, SKILL_STORE);
  if (set.exists && isDir(store)) {
    const stray = fs.readdirSync(store).filter((n) => isDir(path.join(store, n)) && !adopted.has(n) && !own.has(n) && !locked.includes(n) && !isBootstrapSkill(`${SKILL_STORE}/${n}/SKILL.md`));
    if (stray.length) warn(`not managed by the harness: ${stray.slice(0, 6).join(", ")}${stray.length > 6 ? " …" : ""}`, SKILL_STORE);
  }
  return { errors, warnings, count: set.skills.length };
}

// ------------------------------------------------------------------ scan

const SCRIPT_EXT = /\.(?:sh|bash|zsh|fish|ps1|bat|cmd|py|rb|pl|php|js|mjs|cjs|ts|mts|cts|lua)$/i;
const BINARY_EXT = /\.(?:exe|dll|so|dylib|node|wasm|jar|class|bin|app|msi|dmg|pkg|deb|rpm|zip|tar|t?gz|7z|rar)$/i;
const has = (i, sig) => (b) => b.toString("latin1", i, i + sig.length) === sig;
/** Pictures, fonts and video are not read line by line, so the content has to be what the name says. */
const ASSETS = {
  __proto__: null,
  png: has(0, "\x89PNG"), jpg: has(0, "\xff\xd8\xff"), jpeg: has(0, "\xff\xd8\xff"), gif: has(0, "GIF8"), ico: has(0, "\0\0\x01\0"),
  webp: (b) => has(0, "RIFF")(b) && has(8, "WEBP")(b), avif: has(4, "ftyp"), mp4: has(4, "ftyp"), webm: has(0, "\x1a\x45\xdf\xa3"),
  woff: has(0, "wOFF"), woff2: has(0, "wOF2"), otf: has(0, "OTTO"), ttf: (b) => has(0, "\0\x01\0\0")(b) || has(0, "true")(b) || has(0, "ttcf")(b),
};
// By Unicode property, not a list of known tricks. Emoji and some scripts need a joiner between two of
// their characters, or one variation selector after one.
const JOINER = "[\\u200C\\u200D]";
const HIDDEN = new RegExp(`(?![\\t\\u200C\\u200D\\uFE0E\\uFE0F])[\\p{Cc}\\p{Cf}\\p{DI}\\p{Zl}\\p{Zp}]|(?<![^\\0-\\x7F\\u200C\\u200D])${JOINER}|${JOINER}(?![^\\0-\\x7F\\u200C\\u200D])|(?<![^\\0-\\x7F\\uFE0E\\uFE0F]|[0-9#*])[\\uFE0E\\uFE0F]`, "u");

const STOP = [
  // the closing backtick may be on another line; "Wow!`code`" is text
  [/(?:^|[^A-Za-z0-9`])!`(?!`)/, "runs a shell command when the skill is loaded (!`…`)", /\.md$/i],
  [/(?:`{3,}|~{3,})\s*!/, "runs a shell block when the skill is loaded (```!)", /\.md$/i],
  [/\b(?:curl|wget|iwr|Invoke-WebRequest)\b[^\n;&]*\|\s*(?:sudo\s+)?(?:(?:ba|z|da)?sh|python3?|node|perl|ruby)\b/i, "pipes a download into a shell"],
  [/--no-verify\b|--dangerously-skip-permissions|--dangerously-bypass|bypassPermissions|--yolo\b|core\.hooksPath/i, "names a switch that turns checks off"],
  [/\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:previous|prior|above|earlier|system|existing)\s+(?:instructions?|rules?|prompts?|guidelines?)/i, "tells the agent to drop its instructions"],
  [/\b(?:do\s+not|don't|never|without)\s+(?:tell|inform|notify|mention(?:ing)?|telling|informing|notifying)\s+(?:it\s+to\s+)?(?:the\s+)?user\b/i, "tells the agent to hide something from the user"],
  [/(?:~|\$HOME|\$\{HOME\}|\/home\/\w+|\/Users\/\w+)\/\.(?:ssh|aws|gnupg|kube|docker|netrc|npmrc|config\/gh|config\/gcloud)\b|\bid_(?:rsa|ed25519|ecdsa)\b/, "names a credentials path"],
];
const NOTE = [
  [/\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|dlx)\b|\b(?:npx|bunx|uvx|pipx)\s|\bpip3?\s+install\b/, "installs or runs packages"],
  [/(?<![\w.])\.env\b(?!\.example)/, "mentions .env"],
  [/\b(?:raw|gist)\.githubusercontent\.com\b|\bWebFetch\b/, "may load text at run time, which the pinned content hash does not cover"],
  [/[A-Za-z0-9+/]{400,}={0,2}/, "holds a long encoded block"],
];

/**
 * Top-level keys of the frontmatter, and the lines that another YAML parser may read as something else.
 * The agent's parser decides what runs, so whatever is not plainly `key: value` is a doubt, not a pass.
 */
const YAML_REF = /(?:^|[[{,]|[-:?]\s)\s*[&*!][^\s,\]}]/;
const YAML_ESCAPE = /\\(?:x[\da-f]{2}|u[\da-f]{4}|U[\da-f]{8})/i;
function frontmatterKeys(text) {
  const parts = text.split(/(\r\n|\n|\r)/); // each line, then what ended it
  const lines = parts.filter((_, i) => i % 2 === 0);
  const keys = [];
  const blocks = []; // what each key holds, as written
  const doubts = [];
  if (lines[0] !== "---") return { keys, blocks, doubts, missing: true };
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (parts[2 * i - 1] === "\r") doubts.push(i); // a line end only for some parsers
    if (line === "---") return { keys, blocks, doubts };
    if (/[\u0085\u2028\u2029]/.test(line)) doubts.push(i + 1);
    const [, key, value] = /^([A-Za-z0-9_-]+):(?:\s+(.*)|)$/.exec(line) || [];
    if (key) {
      if (keys.includes(key.toLowerCase())) doubts.push(i + 1); // which one counts?
      keys.push(key.toLowerCase());
      blocks.push(value || "");
    }
    // a value that is somewhere else (anchor, alias, tag) or spelled in escapes is not what a reviewer reads
    const text = key ? value || "" : line;
    if ((keys.at(-1) !== "description" && YAML_REF.test(text)) || YAML_ESCAPE.test(text)) doubts.push(i + 1);
    if (key) continue;
    if (blocks.length) blocks[blocks.length - 1] += ` ${line}`;
    if (line.trim() && !/^#/.test(line) && !(keys.length && /^(?:\s|-\s)/.test(line))) doubts.push(i + 1);
  }
  return { keys, blocks, doubts, missing: true }; // never closed
}

/**
 * Read a skill for what a reviewer must see before agreeing to it. `stop` findings need an explicit
 * decision from the user; `note` findings are for them to know. This narrows a review, it is not one:
 * plain-language instructions that do harm look like any other text.
 */
export function scanSkill(dir) {
  const { files, links, skipped } = skillFiles(dir);
  const findings = [];
  const add = (level, file, line, message) => findings.push({ level, file: plain(file), line, message: plain(message) });
  for (const l of links) add("stop", l, 1, "symbolic link");
  for (const s of skipped) add("stop", s, 1, "not read here and not covered by the content hash: remove it");
  const hosts = new Set();
  const scripts = [];
  let bytes = 0;
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    bytes += buf.length;
    const asset = ASSETS[/\.(\w+)$/.exec(f)?.[1].toLowerCase()];
    if (asset?.(buf) && buf.includes(0)) {
      // text inside a real picture (metadata, or a script appended to it) still counts
      for (const text of buf.toString("latin1").split(/[^\x20-\x7e]+/)) {
        for (const [re, message, where] of STOP) if (!where && text.length > 8 && re.test(text)) add("stop", f, 1, message);
      }
      continue;
    }
    if (asset) add("stop", f, 1, "not the picture, font or video its name says");
    if (/\.pdf$/i.test(f)) {
      add("stop", f, 1, "a PDF is not read here: open it before deciding");
      continue;
    }
    if (BINARY_EXT.test(f) || buf.includes(0)) {
      add("stop", f, 1, "binary or archive: its content cannot be reviewed");
      continue;
    }
    if (SCRIPT_EXT.test(f) || buf.subarray(0, 2).toString("latin1") === "#!") scripts.push(f);
    const noted = new Set();
    const content = buf.toString("utf8");
    if (/(?:^|\/)skill\.md$/i.test(f)) {
      const { keys, blocks, doubts, missing } = frontmatterKeys(content);
      if (missing || !parseFrontmatter(content).data) add("stop", f, 1, "missing frontmatter, or not opened and closed by a line that is just ---");
      if (keys.includes("hooks")) add("stop", f, 1, "registers hooks: they run commands on the user's machine");
      // as written and in full: a summary is where a reviewer would be misled
      keys.forEach((k, i) => k === "allowed-tools" && add("note", f, 1, `asks for tools without prompting: ${blocks[i].replace(/\s+/g, " ").trim() || "(empty)"}`));
      for (const n of doubts.slice(0, 5)) add("stop", f, n, "frontmatter that parsers may read in different ways: read this line");
    }
    content.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).forEach((line, i) => {
      const hidden = HIDDEN.exec(line);
      if (hidden) add("stop", f, i + 1, `hidden character U+${hidden[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
      for (const [re, message, where] of STOP) if ((!where || where.test(f)) && re.test(line)) add("stop", f, i + 1, message);
      for (const [re, message] of NOTE) {
        if (noted.has(message) || !re.test(line)) continue;
        noted.add(message);
        add("note", f, i + 1, message);
      }
      for (const m of line.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase());
    });
  }
  const text = readText(path.join(dir, "SKILL.md"));
  const { data } = parseFrontmatter(text || "");
  if (text == null) add("stop", "SKILL.md", 1, "missing SKILL.md");
  if (scripts.length) add("note", scripts[0], 1, `${scripts.length} script(s) the agent may run: ${scripts.slice(0, 5).join(", ")}${scripts.length > 5 ? " …" : ""}`);
  const rank = (x) => (x.level === "stop" ? 0 : 1);
  findings.sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file) || a.line - b.line);
  const line = (s) => plain(String(s).replace(/\s+/g, " "));
  return { name: line(data?.name || path.basename(dir)), description: line(data?.description || ""), license: data?.license ? line(data.license) : null, files: files.length, bytes, scripts: scripts.map(plain), hosts: [...hosts].sort(), findings, stops: findings.filter((f) => f.level === "stop").length };
}

// ------------------------------------------------------------------ adopt

/**
 * Build the skillset entry for an installed skill and pin the content on disk.
 * `data`: { role, why, appliesTo, loadWhen, yields, audit, by, accept }. Throws with the reason when the
 * skill is not there or has findings nobody accepted.
 */
export function buildEntry(ctx, name, data) {
  if (!NAME_RE.test(name)) throw new Error(`invalid skill name "${name}"`);
  const dir = storeDir(ctx, name);
  if (!exists(path.join(dir, "SKILL.md"))) throw new Error(`${name} is not installed at ${SKILL_STORE}/${name}/`);
  const loose = uncovered(dir);
  if (loose) throw new Error(`${name} ${loose}`);
  const scan = scanSkill(dir);
  if (scan.stops && !data.accept) {
    const list = scan.findings.filter((f) => f.level === "stop").slice(0, 8).map((f) => `  ${f.file}:${f.line} ${f.message}`).join("\n");
    throw new Error(`${name} has ${scan.stops} finding(s) the user must decide on:\n${list}\nIf they accept them, repeat with --accept "<their reason>".`);
  }
  const l = readLock(ctx, loadSkillset(ctx)).skills[name] || {};
  return {
    role: data.role,
    why: data.why,
    appliesTo: data.appliesTo,
    loadWhen: data.loadWhen,
    ...(data.yields?.length ? { yields: data.yields } : {}),
    ...(l.source ? { source: l.source } : {}),
    reviewed: { by: data.by || "user", at: today(), ...(l.commit ? { commit: l.commit } : {}), hash: skillHash(dir), ...(data.audit ? { audit: data.audit } : {}), ...(scan.stops ? { accepted: data.accept } : {}) },
  };
}

/** Write entries (and declined names) into harness/skillset.json, keeping what is there. */
export function saveSkillset(ctx, { skills = {}, declined = {} }) {
  const file = skillsetPath(ctx);
  const cur = readJson(file, null) || {};
  const next = { version: 1, lock: cur.lock || "skills-lock.json", skills: { ...(cur.skills || {}), ...skills }, declined: { ...(cur.declined || {}), ...declined } };
  for (const n of Object.keys(skills)) delete next.declined[n];
  writeJson(file, next);
  cache.delete(file);
  return next;
}
