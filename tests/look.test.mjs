// The visual gate: which screens are pending, what closes the look, and the browser driver behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import zlib from "node:zlib";
import { loopbackUrl, findBrowsers } from "../engine/lib/browser.mjs";
import { imageSize } from "../engine/lib/look.mjs";
import { tmpDir, write, gitInit, harness, run, scaffold } from "./helpers.mjs";

const crc32 = zlib.crc32 || ((buf) => { // not in Node.js 18
  let c = ~0;
  for (const b of buf) for (let k = (c = c ^ b, 0); k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return ~c >>> 0;
});

function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.alloc((width + 1) * height, 200))), chunk("IEND", Buffer.alloc(0))]);
}

const PLAN = {
  mode: "greenfield",
  project: { name: "look-demo", summary: "demo", tier: "commercial" },
  components: [
    { name: "web", path: "apps/web", archetype: "web-frontend", stack: ["typescript", "react"] },
    { name: "api", path: "apps/api", archetype: "backend-service", stack: ["typescript"] },
  ],
  ux: { concept: { palette: { paper: "#fff", ink: "#111", brand: "#0F5C66", sand: "#EFE6D8" }, type: "one sans", layout: "list, then detail", signature: "the paper tag" }, kit: ["own components: two screens"] },
  agents: { enabled: ["claude"] },
  ci: { provider: "none" },
};
const NOTES = ["--notes", "The overdue jobs read at a glance now; made their tags solid and the numbers larger."];
// what an agent's host sets; the tests decide for themselves whether they are inside one
const OUTSIDE = { CLAUDECODE: "", GEMINI_CLI: "", CODEX_THREAD_ID: "", CURSOR_AGENT: "" };
const INSIDE = { ...OUTSIDE, CLAUDECODE: "1" };

function project() {
  const root = path.join(tmpDir("hb-look-"), "app");
  fs.mkdirSync(root);
  gitInit(root);
  write(root, { "../plan-look.json": PLAN });
  const r = scaffold(["--plan", path.join(root, "../plan-look.json"), "--root", root]);
  assert.equal(r.code, 0, r.out);
  const look = (args, env = OUTSIDE) => harness(root, ["look", ...args], { env });
  const image = (name, w, h) => {
    fs.mkdirSync(path.join(root, "harness/state/.cache"), { recursive: true });
    fs.writeFileSync(path.join(root, "harness/state/.cache", name), png(w, h));
  };
  return { root, look, image };
}

test("only this machine can be looked at", () => {
  for (const ok of ["localhost:3000", "http://localhost:3000/a?b=1", "127.0.0.1:80", "http://[::1]:5173", "app.localhost:3000", "https://localhost"]) assert.doesNotThrow(() => loopbackUrl(ok), ok);
  for (const bad of ["https://example.com", "localhost.example.com", "http://127.0.0.1.example.com", "file:///etc/hosts", "http://192.168.0.10:3000", "http://user@example.com", "http://localhost@example.com", "javascript:alert(1)"]) assert.throws(() => loopbackUrl(bad), undefined, bad);
});

test("image size is read from PNG, JPEG and WebP headers", () => {
  assert.deepEqual(imageSize(png(390, 844)), { width: 390, height: 844 });
  const jpeg = Buffer.from("ffd8ffe000104a46494600010100000100010000ffc00011080384 05a003012200021101031101".replace(/ /g, ""), "hex");
  assert.deepEqual(imageSize(jpeg), { width: 1440, height: 900 });
  const webp = Buffer.alloc(40);
  webp.write("RIFF", 0, "latin1");
  webp.write("WEBPVP8X", 8, "latin1");
  webp.writeUIntLE(1439, 24, 3);
  webp.writeUIntLE(899, 27, 3);
  assert.deepEqual(imageSize(webp), { width: 1440, height: 900 });
  assert.equal(imageSize(Buffer.from("not an image, just text that is long enough to be read")), null);
});

test("a changed screen is pending until somebody looked at it", { timeout: 240_000 }, () => {
  const { root, look, image } = project();
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, "harness/config.json"), "utf8")).verify.steps.includes("look"));
  assert.equal(look([]).code, 0);
  write(root, { "apps/api/src/a.ts": "export const a = 1;\n", "apps/web/src/a.test.tsx": "export {};\n", "apps/web/src/lib/format.ts": "export const f = 1;\n" });
  assert.equal(look([]).code, 0, "no screen file changed");
  write(root, { "apps/web/src/A.tsx": "export const A = () => <p>Hi</p>;\n" });
  assert.equal(look([]).code, 1);
  assert.match(harness(root, ["verify"], { env: OUTSIDE }).out, /✖ look .*nobody looked/);
  assert.match(harness(root, ["verify", "--ci"], { env: OUTSIDE }).out, /✔ look .*not run in CI/);

  assert.match(look(["done", ...NOTES]).out, /nothing was captured yet/);
  image("phone.png", 390, 844);
  image("desk.png", 1440, 900);
  const at = (n) => path.join("harness/state/.cache", n);
  assert.equal(look(["record", at("phone.png")]).code, 0);
  assert.match(look(["done", ...NOTES]).out, /phone size and a desktop size/);
  assert.equal(look(["record", at("phone.png"), at("desk.png")]).code, 0);
  assert.match(look(["done", "--notes", "ok"]).out, /must say what you saw/);
  assert.match(look([]).out, /not judged yet/);
  assert.equal(look(["done", ...NOTES]).code, 0);
  assert.equal(look([]).code, 0);
  assert.match(harness(root, ["verify"], { env: OUTSIDE }).out, /PASS verify/);

  write(root, { "apps/web/src/A.tsx": "export const A = () => <p>Hello</p>;\n" });
  assert.match(look(["done", ...NOTES]).out, /changed after these pictures/);
  assert.match(look([]).out, /nobody looked since/);
  assert.match(look(["skip", "--reason", "no"]).out, /must say why/);
  assert.equal(look(["skip", "--reason", "this container has no browser"]).code, 0);
  assert.match(harness(root, ["verify"], { env: OUTSIDE }).out, /✔ look .*NOT SEEN/);

  // published work is not asked about again
  run("git", ["add", "-A"], { cwd: root });
  run("git", ["commit", "-qm", "x", "--no-verify"], { cwd: root });
  run("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root });
  fs.rmSync(path.join(root, "harness/state/.cache/look.json"));
  assert.match(look([]).out, /no screen changed here/);
});

test("adopting the harness does not ask about the screens that were already there", { timeout: 240_000 }, () => {
  const root = path.join(tmpDir("hb-look-"), "app");
  write(root, { "apps/web/src/Old.tsx": "export const Old = () => <p>Hi</p>;\n", "../plan.json": { ...PLAN, mode: "brownfield", components: PLAN.components.slice(0, 1) } });
  gitInit(root);
  const r = scaffold(["--plan", path.join(root, "../plan.json"), "--root", root]);
  assert.equal(r.code, 0, r.out);
  const look = () => harness(root, ["look"], { env: OUTSIDE });
  assert.match(look().out, /no screen changed since the harness was installed/);
  write(root, { "apps/web/src/Old.tsx": "export const Old = () => <p>Hello</p>;\n" });
  assert.equal(look().code, 1);
});

test("inside an agent, a picture counts only once it was opened", { timeout: 240_000 }, () => {
  const { root, look, image } = project();
  write(root, { "apps/web/src/A.tsx": "export const A = () => <p>Hi</p>;\n" });
  image("phone.png", 390, 844);
  image("desk.png", 1440, 900);
  const files = ["phone.png", "desk.png"].map((n) => path.join(root, "harness/state/.cache", n));
  const open = (f) => harness(root, ["hook", "post-tool", "--agent", "claude"], { input: JSON.stringify({ session_id: "s", cwd: root, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: f } }) });
  look(["record", ...files], INSIDE);
  open(files[0]);
  // Codex opens images with a tool its hooks do not see: it cannot be held to this
  assert.equal(look(["done", ...NOTES], { ...OUTSIDE, CODEX_THREAD_ID: "1" }).code, 0);
  look(["record", ...files], INSIDE);
  const r = look(["done", ...NOTES], INSIDE);
  assert.equal(r.code, 1);
  assert.match(r.out, /never opened:\n\s+\S*desk\.png/);
  assert.doesNotMatch(r.out, /phone\.png/);
  open(files[1]);
  // the same name with other content is another picture
  image("desk.png", 1441, 900);
  look(["record", ...files], INSIDE);
  assert.match(look(["done", ...NOTES], INSIDE).out, /never opened/);
  open(files[1]);
  assert.equal(look(["done", ...NOTES], INSIDE).code, 0);

  // screens that came out the same are not opened twice; only the new one is listed
  image("desk.png", 1443, 900);
  const again = look(["record", ...files], INSIDE).out;
  assert.match(again, /\/desk\.png\n/);
  assert.match(again, /1 identical to pictures already opened, no need to open again: phone\.png/);
  open(files[1]);
  const same = look(["record", ...files], INSIDE).out;
  assert.match(same, /2 identical to pictures already opened/);
  assert.match(same, /Nothing looks different/);
  assert.match(look([], INSIDE).out, /every picture was opened/);

  // pictures from another tool may live outside the project
  const outside = [["p.png", 391, 844], ["d.png", 1442, 900]].map(([n, w, h]) => {
    const f = path.join(tmpDir("hb-shots-"), n);
    fs.writeFileSync(f, png(w, h));
    return f;
  });
  look(["record", ...outside], INSIDE);
  assert.match(look(["done", ...NOTES], INSIDE).out, /never opened/);
  outside.forEach(open);
  assert.equal(look(["done", ...NOTES], INSIDE).code, 0);
});

const page = (body) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>t</title><style>body{margin:20px}</style><body>${body}</body></html>`;
const ROUTES = {
  "/": page('<h1>Sign in</h1><form action="/in"><label>Email <input name="e" type="email"></label><button>Enter now</button></form>'),
  "/wide": page('<div class="grid" style="width:900px;background:#cde">Wide</div>'),
  "/blank": page(""),
  "/broken": page('<h1>Broken</h1><img src="https://example.com/x.png"><script>console.error("boom"); throw new Error("late")</script>'),
};

test("look: pictures, findings and steps with a real browser", { timeout: 240_000, skip: findBrowsers().length ? false : "no Chromium-based browser here" }, async () => {
  const { root, look } = project();
  write(root, { "apps/web/src/A.tsx": "export const A = () => <p>Hi</p>;\n" });
  // its own process: the CLI runs synchronously below and would starve a server in this one
  write(root, { "../look-server.mjs": `import http from "node:http"; const R = ${JSON.stringify(ROUTES)}; const page = ${page};
const s = http.createServer((q, r) => { const u = new URL(q.url, "http://x"); r.setHeader("content-type", "text/html"); r.end(u.pathname === "/in" ? page("<h1>Welcome " + u.searchParams.get("e") + "</h1>") : R[u.pathname] || ""); }).listen(0, "127.0.0.1", () => console.log(s.address().port));` });
  const server = spawn(process.execPath, [path.join(root, "../look-server.mjs")], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    const port = await new Promise((r) => server.stdout.once("data", (d) => r(String(d).trim())));
    const url = `http://127.0.0.1:${port}`;
    const r = look([url, "/", "/wide", "/blank", "/broken"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /wide at 390x844: the page scrolls sideways by \d+px \(first past the edge: div\.grid\)/);
    assert.doesNotMatch(r.out, /wide at 1440x900: the page scrolls/);
    assert.match(r.out, /blank at 390x844: nothing is drawn/);
    assert.match(r.out, /console error: boom/);
    assert.match(r.out, /Error: late/);
    assert.match(r.out, /example\.com was not loaded/);
    const dir = path.join(root, "harness/state/.cache/look");
    assert.deepEqual(imageSize(fs.readFileSync(path.join(dir, "home-390x844.png"))), { width: 780, height: 1688 });
    assert.deepEqual(imageSize(fs.readFileSync(path.join(dir, "home-1440x900.png"))), { width: 1440, height: 900 });
    assert.match(look(["done", ...NOTES]).out, /fix these, or explain/);

    // a run that fails keeps the pictures of the one before
    assert.match(look(["127.0.0.1:59999", "/"]).out, /is the app running\?/);
    assert.equal(fs.readdirSync(dir).length, 8);

    write(root, { "steps.mjs": 'export default async ({ goto, fill, click, waitFor, shot }) => { await goto("/"); await fill("Email", "ana@example.invalid"); await click("Enter now"); await waitFor("Welcome ana@example.invalid"); await shot("agenda"); };\n' });
    const s = look([url, "--steps", "steps.mjs"]);
    assert.equal(s.code, 0, s.out);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["agenda-1440x900.png", "agenda-390x844.png"]);
    assert.equal(look(["done", ...NOTES]).code, 0);

    // a browser that dies half way (seen on Linux: SIGSEGV) costs one more try, not the run
    if (process.platform === "win32") return;
    const crash = (times) => write(root, { deaths: "", "crash.mjs": `import fs from "node:fs"; import { execFileSync } from "node:child_process";
export default async ({ goto, shot }) => { await goto("/"); await shot("before"); if (fs.readFileSync("deaths", "utf8").length < ${times}) { fs.appendFileSync("deaths", "x");
for (const l of execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).split("\\n")) { const [, pid, ppid, cmd] = /^\\s*(\\d+)\\s+(\\d+)\\s+(.*)/.exec(l) || []; if (Number(ppid) === process.pid && cmd.includes("harness-look-")) process.kill(Number(pid), "SIGKILL"); } }
await goto("/wide"); await shot("after"); };\n` });
    crash(1);
    const once = look([url, "--steps", "crash.mjs"]);
    assert.equal(once.code, 0, once.out);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["after-1440x900.png", "after-390x844.png", "before-1440x900.png", "before-390x844.png"]);
    assert.equal(once.out.match(/the page scrolls sideways/g).length, 1, "findings of the lost try are not repeated");
    crash(2);
    const twice = look([url, "--steps", "crash.mjs"]);
    assert.equal(twice.code, 1);
    assert.match(twice.out, /the browser exited \(SIGKILL\)/);
  } finally {
    server.kill();
  }
});

test("no browser: the command says what can be done instead", { timeout: 120_000 }, () => {
  const { root, look } = project();
  write(root, { "apps/web/src/A.tsx": "export const A = () => <p>Hi</p>;\n" });
  if (process.platform === "darwin" || process.platform === "win32") return; // installed browsers are found by absolute path there
  const empty = tmpDir("hb-nob-");
  const r = look(["localhost:3000"], { ...OUTSIDE, HOME: empty, XDG_CACHE_HOME: empty, PLAYWRIGHT_BROWSERS_PATH: empty, PUPPETEER_CACHE_DIR: empty, CHROME_PATH: "", HARNESS_BROWSER: "", PATH: path.dirname(process.execPath) === "/usr/bin" ? empty : path.dirname(process.execPath) });
  assert.equal(r.code, 1);
  assert.match(r.out, /look record|look skip/);
});
