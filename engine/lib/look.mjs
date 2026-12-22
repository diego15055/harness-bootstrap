// The visual gate: whoever changes a screen looks at it before calling the work done.
// Tests and linters cannot tell that a screen is ugly, empty or confusing. `harness look` takes the
// pictures, the agent opens and judges them, and `verify` fails while a changed screen was not seen.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { git, isGitRepo, listFiles, changedFiles, readJson, writeJson, exists } from "./util.mjs";
import { normalizePath } from "./glob.mjs";
import { ARCHETYPE_GROUPS } from "./config.mjs";
import { cacheDir } from "./state.mjs";
import { canonical } from "./policy.mjs";
import { openBrowser, openPage, loopbackUrl, importSteps } from "./browser.mjs";

export const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1440, height: 900 }];
const NARROW = 500;
const WIDE = 1000;
const UI_FILE = /\.(?:tsx|jsx|vue|svelte|astro|html|css|scss|sass|less|styl|swift|kt|dart|xaml)$/i;
const NOT_SHOWN = /(?:^|\/)(?:__tests__|tests?|e2e|stories|fixtures)\/|\.(?:test|spec|stories)\.[^/]+$/i;
const IMAGE = /\.(?:png|jpe?g|webp)$/i;

const lookDir = (ctx) => path.join(cacheDir(ctx), "look");
const recordPath = (ctx) => path.join(cacheDir(ctx), "look.json");
const readsPath = (ctx) => path.join(cacheDir(ctx), "reads.json");
// the project may be reached through a symbolic link (macOS: /var → /private/var)
const relOf = (ctx, f) => {
  const rel = path.relative(canonical(ctx.root), canonical(f));
  return normalizePath(rel.startsWith("..") || path.isAbsolute(rel) ? f : rel);
};
const digest = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);

export function uiComponents(config) {
  return (config.components || []).filter((c) => ARCHETYPE_GROUPS.ui.includes(c.archetype));
}

const isUiFile = (ctx) => {
  const comps = uiComponents(ctx.config);
  return (f) => UI_FILE.test(f) && !NOT_SHOWN.test(f) && comps.some((c) => c.path === "." || f.startsWith(`${c.path}/`));
};

/** Identity of everything that decides how the screens look. */
export function uiFingerprint(ctx) {
  const h = createHash("sha256");
  const files = listFiles(ctx.root).filter(isUiFile(ctx)).sort();
  for (const f of files) h.update(f).update("\0").update(digest(fs.readFileSync(path.join(ctx.root, f)))).update("\n");
  return { files: files.length, id: h.digest("hex").slice(0, 16) };
}

/** Screen files changed here and not published yet: uncommitted, or in commits the remote does not have. */
export function pendingUi(ctx) {
  if (!isGitRepo(ctx.root)) return listFiles(ctx.root).filter(isUiFile(ctx));
  const ref = (r) => git(ctx.root, ["rev-parse", "--verify", "--quiet", `${r}^{commit}`])?.trim();
  if (!ref("HEAD")) return listFiles(ctx.root).filter(isUiFile(ctx));
  const base = ["@{upstream}", "origin/HEAD", "origin/main", "origin/master"].find(ref);
  if (base) return changedFiles(ctx.root, base).filter(isUiFile(ctx));
  // no remote: compare with the default branch, and on that branch itself with nothing
  const local = ["main", "master"].find((b) => ref(b) && ref(b) !== ref("HEAD"));
  return local ? changedFiles(ctx.root, local).filter(isUiFile(ctx)) : listFiles(ctx.root).filter(isUiFile(ctx));
}

function readRecord(ctx) {
  try {
    return readJson(recordPath(ctx), null);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ which images the agent opened

const HOSTS = { CLAUDECODE: "claude", GEMINI_CLI: "gemini", CURSOR_AGENT: "cursor", CODEX_THREAD_ID: "codex" };
const recent = (at, ms) => Boolean(at) && Date.now() - Date.parse(at) < ms;

function readReads(ctx) {
  try {
    return readJson(readsPath(ctx), null) || {};
  } catch {
    return {}; // unreadable: start again
  }
}

/**
 * Called by the post-tool hook: it is the only witness that an image was really opened. Images are known
 * by content, so it does not matter where they are or through which path they were read.
 */
export function noteReads(ctx, agent, files) {
  const cur = readReads(ctx);
  const images = files.filter((f) => IMAGE.test(f) && exists(f));
  if (!images.length && recent(cur.agents?.[agent], 3_600_000)) return;
  const seen = [...new Set([...(cur.seen || []), ...images.map((f) => digest(fs.readFileSync(f)))])].slice(-300);
  writeJson(readsPath(ctx), { agents: { ...cur.agents, [agent]: new Date().toISOString() }, seen });
}

/**
 * Images of the record that were not opened — or null when nothing here can tell: a person at a terminal,
 * or an agent whose hooks do not report reads (each one proves that it does by reporting some).
 */
function unopened(ctx, shots) {
  const reads = readReads(ctx);
  const witnessed = Object.entries(HOSTS).some(([k, agent]) => process.env[k] && recent(reads.agents?.[agent], 86_400_000));
  return witnessed ? shots.filter((s) => !reads.seen.includes(s.sha)) : null;
}

/** Pictures to open now, and those identical to one that was already opened (a new run of the same screens). */
export function toOpen(ctx, shots) {
  const fresh = unopened(ctx, shots) ?? shots;
  return { fresh, same: shots.filter((s) => !fresh.includes(s)) };
}

// ------------------------------------------------------------------ capture

const slug = (s) => String(s).replace(/^\/+|\/+$/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "home";
const BLOCKING = { overflow: true, blank: true, exception: true, request: true };

/** Screenshot routes (or a steps file) at each viewport and save the record. */
export async function capture(ctx, { url, routes = [], steps, viewports = VIEWPORTS }) {
  const base = loopbackUrl(url);
  const script = steps ? await importSteps(steps) : null;
  const dir = lookDir(ctx);
  const ui = uiFingerprint(ctx);
  const images = new Map();
  const shots = [];
  const findings = [];
  let browser;
  const captureAt = async (vp) => {
    const got = { images: new Map(), shots: [], findings: [] };
    browser = await openBrowser({ like: browser });
    try {
      const page = await openPage(browser, base.href, vp);
      const size = `${vp.width}x${vp.height}`;
      const shot = async (name, opts) => {
        const s = await page.shot(opts);
        const label = slug(name ?? s.path);
        let file = `${label}-${size}.png`;
        for (let i = 2; images.has(file) || got.images.has(file); i++) file = `${label}-${i}-${size}.png`;
        got.images.set(file, s.png);
        got.shots.push({ file: relOf(ctx, path.join(dir, file)), sha: digest(s.png), screen: name ?? s.path, width: vp.width, height: vp.height, ...(s.cut ? { cut: true } : {}) });
        if (s.overflow) got.findings.push({ kind: "overflow", where: `${label} at ${size}`, text: `the page scrolls sideways by ${s.overflow}px${s.widest ? ` (first past the edge: ${s.widest})` : ""}` });
        if (s.blank) got.findings.push({ kind: "blank", where: `${label} at ${size}`, text: "nothing is drawn" });
      };
      if (script) await script({ ...page, shot });
      for (const r of routes.length || script ? routes : [base.pathname + base.search]) {
        await page.goto(r);
        await shot(r);
      }
      for (const i of page.issues) got.findings.push({ kind: i.kind, where: size, text: i.text });
      return got;
    } catch (e) {
      e.browserDied = browser.died();
      throw e;
    } finally {
      await browser.close();
    }
  };
  for (const vp of viewports) {
    // browsers do crash, mostly on small CI machines: start this size again, once
    const got = await captureAt(vp).catch((e) => {
      if (!e.browserDied) throw e;
      return captureAt(vp);
    });
    for (const [file, png] of got.images) images.set(file, png);
    shots.push(...got.shots);
    findings.push(...got.findings);
  }
  if (!shots.length) throw new Error("no screen was captured: the steps file never called shot()");
  // only now: a run that failed half way must not take the previous pictures with it
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, png] of images) fs.writeFileSync(path.join(dir, file), png);
  const record = { at: new Date().toISOString(), ui: ui.id, shots, findings };
  writeJson(recordPath(ctx), record);
  return record;
}

/** Width and height from the header of a PNG, JPEG or WebP file. */
export function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 30 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const kind = buf.toString("latin1", 12, 16);
    if (kind === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (kind === "VP8L") return { width: 1 + (buf.readUInt16LE(21) & 0x3fff), height: 1 + ((buf.readUInt32LE(21) >> 14) & 0x3fff) };
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (buf.length > 4 && buf.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < buf.length; i += 2 + buf.readUInt16BE(i + 2)) {
      if (buf[i] !== 0xff) return null;
      if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(buf[i + 1])) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
  }
  return null;
}

/** Use screenshots taken by another tool (a simulator, an end-to-end suite, the agent's own browser). */
export function record(ctx, files) {
  const shots = files.map((f) => {
    const abs = path.resolve(f);
    if (!exists(abs)) throw new Error(`${f} does not exist`);
    const buf = fs.readFileSync(abs);
    const size = imageSize(buf);
    if (!size) throw new Error(`${f} is not a PNG, JPEG or WebP image`);
    return { file: relOf(ctx, abs), sha: digest(buf), screen: path.basename(f), ...size };
  });
  const rec = { at: new Date().toISOString(), ui: uiFingerprint(ctx).id, shots, findings: [] };
  writeJson(recordPath(ctx), rec);
  return rec;
}

// ------------------------------------------------------------------ close

const needsBothSizes = (ctx) => uiComponents(ctx.config).some((c) => c.archetype === "web-frontend");

/** Close the look: what was seen, and what changed because of it. Throws with what is missing. */
export function finish(ctx, { notes, accept }) {
  const rec = readRecord(ctx);
  if (!rec?.shots) throw new Error("nothing was captured yet: run `harness look <url> [routes…]`");
  if (rec.ui !== uiFingerprint(ctx).id) throw new Error("the screens changed after these pictures were taken: run `harness look` again and open the new ones");
  if (String(notes || "").trim().length < 40) throw new Error('--notes must say what you saw and what you changed because of it, in a sentence or two');
  const widths = rec.shots.map((s) => s.width);
  if (needsBothSizes(ctx) && !(widths.some((w) => w <= NARROW * 2) && widths.some((w) => w >= WIDE))) throw new Error("look at a phone size and a desktop size (e.g. 390x844 and 1440x900)");
  const closed = unopened(ctx, rec.shots);
  if (closed?.length) throw new Error(`these pictures were taken but never opened:\n  ${closed.map((s) => s.file).join("\n  ")}\nOpen each one and judge it.`);
  const blocking = rec.findings.filter((f) => BLOCKING[f.kind]);
  if (blocking.length && !accept) throw new Error(`fix these, or explain with --accept "<reason>":\n  ${blocking.map((f) => `${f.where}: ${f.text}`).join("\n  ")}`);
  const next = { ...rec, done: { at: new Date().toISOString(), notes: String(notes).trim(), ...(accept ? { accepted: accept } : {}) } };
  writeJson(recordPath(ctx), next);
  return next;
}

/** No way to see the screens here. `verify` passes and keeps saying so. */
export function skip(ctx, reason) {
  if (String(reason || "").trim().length < 20) throw new Error("--reason must say why the screens cannot be seen here");
  writeJson(recordPath(ctx), { at: new Date().toISOString(), ui: uiFingerprint(ctx).id, skipped: String(reason).trim() });
}

/** Take the screens as they are today for seen: only later changes are asked about. */
export function startLook(ctx) {
  writeJson(recordPath(ctx), { at: new Date().toISOString(), ui: uiFingerprint(ctx).id, start: true });
}

/** State of the gate: { ok, state, summary, details? }. */
export function lookStatus(ctx) {
  if (!uiComponents(ctx.config).length) return { ok: true, state: "none", summary: "no UI component" };
  const ui = uiFingerprint(ctx);
  if (!ui.files) return { ok: true, state: "none", summary: "no screens yet" };
  const rec = readRecord(ctx);
  const current = rec?.ui === ui.id;
  if (current && rec.done) return { ok: true, state: "seen", summary: `${rec.shots.length} screenshot(s) judged${rec.done.accepted ? `; accepted: ${rec.done.accepted}` : ""}`, record: rec };
  if (current && rec.skipped) return { ok: true, state: "skipped", summary: `NOT SEEN — ${rec.skipped}. Say so when you report this work`, record: rec };
  if (current && rec.start) return { ok: true, state: "unchanged", summary: "no screen changed since the harness was installed", record: rec };
  const pending = pendingUi(ctx);
  if (!pending.length) return { ok: true, state: "unchanged", summary: "no screen changed here" };
  const cli = `node ${ctx.harnessRel}/bin/harness.mjs`;
  if (current && rec.shots) {
    const { fresh } = toOpen(ctx, rec.shots);
    const list = fresh.length ? `\n  ${fresh.map((s) => s.file).join("\n  ")}` : "";
    return { ok: false, state: "captured", summary: "pictures taken, not judged yet", details: `  ${fresh.length ? "open each of these" : "every picture was opened"}, fix what is wrong, then: ${cli} look done --notes "<what you saw and changed>"${list}`, record: rec };
  }
  return { ok: false, state: "pending", summary: `${pending.length} screen file(s) changed and nobody looked${rec ? " since" : ""}`, details: `  start the app, then: ${cli} look http://localhost:<port> [/route …]\n  no browser possible here: ${cli} look skip --reason "<why>"`, record: rec };
}
