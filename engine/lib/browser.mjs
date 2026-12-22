// A small driver for a browser that is already on this machine: DevTools protocol over a pipe, no
// dependency and no port. It opens loopback addresses only, and the browser itself is told to resolve
// nothing else, so looking at a screen never reaches the network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDir } from "./util.mjs";

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|[\w-]+(?:\.[\w-]+)*\.localhost)$/i;

export function loopbackUrl(input) {
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `http://${input}`);
  if (!/^https?:$/.test(url.protocol) || !LOOPBACK.test(url.hostname)) throw new Error(`${url.origin} is not a local address: \`harness look\` opens only the app running on this machine`);
  return url;
}

// ------------------------------------------------------------------ find

const isFile = (f) => {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false;
  }
};

/** Executables under a browser cache laid out as <dir>/<build>/…/<name>, newest build first. */
function cached(dir, builds, names, depth = 6) {
  if (!isDir(dir)) return [];
  const num = (s) => Number(/(\d+)(?!.*\d)/.exec(s)?.[1] || 0);
  const out = [];
  const visit = (d, left) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && left) visit(p, left - 1);
      else if (e.isFile() && names.includes(e.name)) out.push(p);
    }
  };
  for (const b of fs.readdirSync(dir).filter((n) => builds.test(n)).sort((a, b) => num(b) - num(a))) if (isDir(path.join(dir, b))) visit(path.join(dir, b), depth);
  return out;
}

/** Browsers to try, in order. Headless shells first: they start where a desktop Chrome is not allowed to. */
export function findBrowsers(env = process.env, platform = process.platform, home = os.homedir()) {
  const caches = {
    darwin: path.join(home, "Library/Caches"),
    win32: env.LOCALAPPDATA || path.join(home, "AppData/Local"),
  }[platform] || env.XDG_CACHE_HOME || path.join(home, ".cache");
  const playwright = env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== "0" ? env.PLAYWRIGHT_BROWSERS_PATH : path.join(caches, "ms-playwright");
  const puppeteer = env.PUPPETEER_CACHE_DIR || path.join(home, ".cache/puppeteer");
  const shell = ["chrome-headless-shell", "headless_shell", "chrome-headless-shell.exe", "headless_shell.exe"];
  const chrome = ["Google Chrome for Testing", "Chromium", "chrome", "chrome.exe"];
  const installed = {
    darwin: ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"].flatMap((n) => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${home}/Applications/${n}.app/Contents/MacOS/${n}`]),
    win32: [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [path.join(d, "Google/Chrome/Application/chrome.exe"), path.join(d, "Microsoft/Edge/Application/msedge.exe")]),
  }[platform] || (env.PATH || "").split(":").filter(Boolean).flatMap((d) => ["chrome-headless-shell", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].map((n) => path.join(d, n)));
  const list = [
    env.HARNESS_BROWSER,
    ...cached(playwright, /^chromium_headless_shell-/, shell),
    ...cached(puppeteer, /^chrome-headless-shell$/, shell),
    env.CHROME_PATH,
    ...cached(playwright, /^chromium-/, chrome),
    ...cached(puppeteer, /^chrome$/, chrome),
    ...installed,
  ].filter((f) => f && isFile(f));
  return [...new Set(list)];
}

// ------------------------------------------------------------------ drive

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch(file, { flags, timeoutMs }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "harness-look-"));
  const args = [
    "--headless", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-crash-reporter", "--disable-breakpad", "--disable-dev-shm-usage",
    "--disable-features=Translate,OptimizationHints,MediaRouter", "--mute-audio", "--hide-scrollbars", "--force-color-profile=srgb", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]",
    ...flags, "about:blank",
  ];
  let child;
  try {
    child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true });
  } catch (e) {
    fs.rmSync(profile, { recursive: true, force: true });
    throw e;
  }
  const [, , stderr, input, output] = child.stdio;
  let log = "";
  stderr.on("data", (d) => (log = (log + d).slice(-4000)));
  const pending = new Map();
  const listeners = new Set();
  let nextId = 0;
  let closed = null;
  const fail = (why) => {
    closed ||= new Error(why);
    for (const p of pending.values()) p.reject(closed);
    pending.clear();
  };
  child.on("error", (e) => fail(e.message));
  child.on("exit", (code, signal) => fail(`the browser exited (${signal || code})${log.trim() ? `: ${log.trim().split("\n").pop().slice(0, 200)}` : ""}`));
  for (const s of [input, output, stderr]) s.on("error", () => {});
  let chunks = [];
  output.on("data", (d) => {
    let from = 0;
    for (let i = d.indexOf(0); i !== -1; i = d.indexOf(0, from)) {
      chunks.push(d.subarray(from, i));
      from = i + 1;
      const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      chunks = [];
      if (msg.id) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result);
      } else for (const l of listeners) l(msg);
    }
    if (from < d.length) chunks.push(d.subarray(from));
  });
  const send = (method, params = {}, sessionId, ms = timeoutMs) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(closed);
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} got no answer in ${ms / 1000}s`));
      }, ms);
      const done = (fn) => (v) => {
        clearTimeout(timer);
        fn(v);
      };
      pending.set(id, { resolve: done(resolve), reject: done(reject) });
      input.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  const close = async () => {
    if (!closed) await send("Browser.close", {}, undefined, 3000).catch(() => {});
    for (let i = 0; i < 20 && child.exitCode === null && child.signalCode === null; i++) await sleep(50);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await sleep(50);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* the system clears its temp directory */
    }
  };
  return { file, flags, send, close, died: () => Boolean(closed), on: (l) => (listeners.add(l), () => listeners.delete(l)) };
}

// Some containers forbid the browser's own sandbox, and the sandboxes of coding agents also forbid its
// helper processes. Only pages of this machine load here, so less isolation is acceptable.
const WAYS_TO_START = [[], ["--no-sandbox"], ["--no-sandbox", "--single-process", "--no-zygote"]];

/** Answering is not enough: a browser whose helper processes were refused hangs on its first page. */
async function probe(b) {
  // the page it starts with: a single-process browser dies when a second one is opened or closed
  let page;
  for (const end = Date.now() + 8000; !page && Date.now() < end; await sleep(50)) page = (await b.send("Target.getTargets", {}, undefined, 8000)).targetInfos.find((t) => t.type === "page");
  if (!page) throw new Error("it opened no page");
  b.sessionId = (await b.send("Target.attachToTarget", { targetId: page.targetId, flatten: true }, undefined, 8000)).sessionId;
  await b.send("Runtime.evaluate", { expression: "1" }, b.sessionId, 8000);
}

/**
 * Start the first browser that answers; `like` is one that did, to start the same again. Throws with every
 * reason when none does. One browser shows one page: `openPage` uses the one it starts with.
 */
export async function openBrowser({ like, browsers = like ? [like.file] : findBrowsers(), timeoutMs = 20_000 } = {}) {
  const tried = [];
  for (const file of browsers) {
    for (const flags of like ? [like.flags] : WAYS_TO_START) {
      let b;
      try {
        b = launch(file, { flags, timeoutMs });
        await probe(b);
        return b;
      } catch (e) {
        tried.push(`${[file, ...flags].join(" ")}: ${e.message}`);
        await b?.close();
      }
    }
  }
  const e = new Error(tried.length ? `no browser started:\n  ${tried.join("\n  ")}` : "no Chromium-based browser found on this machine");
  e.noBrowser = true;
  throw e;
}

// Finds an element by CSS selector, else by label, accessible name or visible text.
const FIND = `(want) => {
  const visible = (e) => e && e.getClientRects().length > 0;
  try { const e = [...document.querySelectorAll(want)].find(visible); if (e) return e; } catch {}
  const norm = (s) => (s || "").replace(/\\s+/g, " ").trim().toLowerCase();
  const w = norm(want);
  const name = (e) => norm(e.getAttribute("aria-label") || (e.labels && e.labels[0] && e.labels[0].textContent) || e.placeholder || (e.type === "submit" && e.value) || e.textContent || e.title);
  const all = [...document.querySelectorAll("button,a,input,select,textarea,summary,[role],[tabindex],label,h1,h2,h3,p,li,td,span")].filter(visible);
  return all.find((e) => name(e) === w) || all.find((e) => name(e).includes(w)) || null;
}`;

/** The browser's page at one size, with the few actions needed to reach a screen. */
export async function openPage(browser, base, { width, height }) {
  const mobile = width < 700;
  const { sessionId } = browser;
  const send = (m, p) => browser.send(m, p, sessionId);
  const issues = [];
  const note = (kind, text) => {
    const t = String(text).replace(/\s+/g, " ").slice(0, 240);
    if (!issues.some((i) => i.kind === kind && i.text === t)) issues.push({ kind, text: t });
  };
  const inflight = new Map();
  let lastBusy = Date.now();
  browser.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    const p = msg.params;
    if (msg.method === "Runtime.exceptionThrown") note("exception", p.exceptionDetails.exception?.description?.split("\n")[0] || p.exceptionDetails.text);
    else if (msg.method === "Runtime.consoleAPICalled" && p.type === "error") note("console", p.args.map((a) => a.value ?? a.description ?? "").join(" "));
    else if (msg.method === "Network.requestWillBeSent") {
      lastBusy = Date.now();
      if (!/^(?:data|blob):/.test(p.request.url)) inflight.set(p.requestId, p.request.url);
    } else if (msg.method === "Network.responseReceived") {
      if (p.response.status >= 500) note("request", `${p.response.status} ${p.response.url}`);
      // event streams stay open for as long as the page does
      if (/event-stream/.test(p.response.mimeType)) inflight.delete(p.requestId);
    } else if (msg.method === "Network.loadingFinished" || msg.method === "Network.loadingFailed") {
      const url = inflight.get(p.requestId);
      inflight.delete(p.requestId);
      lastBusy = Date.now();
      if (p.errorText === "net::ERR_NAME_NOT_RESOLVED" && url) note("external", `${new URL(url).host} was not loaded: only local addresses are open here`);
    } else if (msg.method === "Page.javascriptDialogOpening") {
      note("dialog", `native ${p.type} dialog: ${p.message}`);
      send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    }
  });
  for (const d of ["Page", "Runtime", "Network"]) await send(`${d}.enable`);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text);
    return r.result.value;
  };
  /** Until requests stop and fonts are in; a page that polls is not waited for longer than `max`. */
  const settle = async (max = 8000) => {
    const start = Date.now();
    lastBusy = Date.now();
    while (Date.now() - start < max && (inflight.size || Date.now() - lastBusy < 400)) await sleep(50);
    await evaluate("document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))").catch(() => {});
  };
  const waitFor = async (want, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await evaluate(`Boolean((${FIND})(${JSON.stringify(want)}))`).catch(() => false)) return;
    throw new Error(`"${want}" did not appear in ${ms / 1000}s`);
  };
  const act = async (want, body) => {
    await waitFor(want);
    await evaluate(`(() => { const e = (${FIND})(${JSON.stringify(want)}); ${body} })()`);
    await settle();
  };
  return {
    issues,
    width,
    height,
    evaluate,
    waitFor,
    async goto(to) {
      const url = loopbackUrl(new URL(to, base).href);
      const r = await send("Page.navigate", { url: url.href });
      if (r.errorText) throw new Error(`${url.href}: ${r.errorText}${/REFUSED/.test(r.errorText) ? " — is the app running?" : ""}`);
      for (const end = Date.now() + 15_000; Date.now() < end; await sleep(50)) if ((await evaluate("document.readyState").catch(() => "")) === "complete") break;
      await settle();
    },
    click: (want) => act(want, "(e.closest('button,a,label,summary,[role]') || e).click();"),
    // frameworks track the value through the native setter, so assigning to `value` is not enough
    fill: (want, value) =>
      act(
        want,
        `const f = e.control || e; f.focus();
         const proto = f.tagName === "TEXTAREA" ? HTMLTextAreaElement : f.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
         Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(f, ${JSON.stringify(String(value))});
         f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); f.blur();`,
      ),
    /**
     * PNG of the page from `top`, up to two screens tall (a taller one is shrunk until nobody can read it),
     * with what can be measured about it.
     */
    async shot({ top = 0 } = {}) {
      // a phone browser zooms out to fit wide content, so `innerWidth` hides exactly what is looked for here
      const m = await evaluate(`(() => {
        const W = ${width};
        const d = document.documentElement, b = document.body;
        const wide = [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1 && getComputedStyle(e).position !== "fixed"; });
        const scrolls = (e) => { for (let p = e.parentElement; p && p !== b; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
        const first = wide.find((e) => !scrolls(e));
        return {
          height: Math.max(d.scrollHeight, b ? b.scrollHeight : 0),
          overflow: d.scrollWidth > W + 1 ? d.scrollWidth - W : 0,
          widest: first ? first.tagName.toLowerCase() + (first.id ? "#" + first.id : "") + (typeof first.className === "string" && first.className ? "." + first.className.trim().split(/\\s+/)[0] : "") : null,
          blank: !b || (!b.innerText.trim() && !b.querySelector("img,svg,canvas,video")),
          title: document.title,
          path: location.pathname + location.search,
        };
      })()`);
      const tall = Math.min(Math.max(m.height - top, height), height * 2);
      const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: top + tall > height, clip: { x: 0, y: top, width, height: tall, scale: 1 } });
      return { png: Buffer.from(data, "base64"), cut: m.height > top + tall, ...m };
    },
  };
}

export const importSteps = async (file) => {
  const mod = await import(pathToFileURL(path.resolve(file)).href);
  if (typeof mod.default !== "function") throw new Error(`${file} must \`export default async ({ goto, fill, click, waitFor, shot }) => { … }\``);
  return mod.default;
};
