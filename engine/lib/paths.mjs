// Paths for the command policy. Everything it compares is an absolute path with forward slashes:
// "/repo/src" on POSIX systems, "C:/repo/src" or "//server/share/x" on Windows. On POSIX the `path`
// exported here is node:path unchanged; on Windows its results use "/", and `toAbs` understands the
// spellings the shells found there accept (C:\x, /c/x of Git Bash, /mnt/c/x of WSL, \\?\C:\x …).
import nodePath from "node:path";
import os from "node:os";

export const WIN = process.platform === "win32";
/** A part of a path that is only known at run time (see shell.mjs). */
export const UNKNOWN = "\uE005";
const MARK = /[\uE001-\uE00A]/;
// Git Bash, Cygwin and WSL names of the drives, and Git Bash's name of the temp directory
const DRIVE_MOUNT = /^(?:\/proc)?(?:\/cygdrive|\/mnt)?\/([A-Za-z])(?=\/|$)/;
const TMP_MOUNT = /^\/tmp(?=\/|$)/;
// a drive letter only known at run time: /$X, /cygdrive/$X, /mnt/$X
const UNKNOWN_MOUNT = /^(?:(?:\/proc)?\/cygdrive|\/mnt)?\/[^/]*[\uE001-\uE00A][^/]*/;
// a ":" between brackets belongs to a pattern ([:e], [[:alpha:]]): it opens no stream name
const BRACKETED = /[\[\uE003].*[\]\uE004]/g;
// Git Bash's "/" is the folder Git is installed in, at its usual places
const GIT_ROOT = /^[A-Za-z]:\/(?:Program Files(?: \(x86\))?|Users\/[^/]+\/AppData\/Local\/Programs)\/Git(?=\/|$)/i;

const slash = (p) => (WIN ? p.replace(/\\/g, "/") : p);
const slashed = (fn) => (...args) => slash(fn(...args));

export const path = !WIN ? nodePath : {
  ...nodePath,
  sep: "/",
  resolve: slashed(nodePath.resolve),
  join: slashed(nodePath.join),
  relative: slashed(nodePath.relative),
  dirname: slashed(nodePath.dirname),
};

export const homedir = () => slash(os.homedir());
export const tmpdir = () => slash(os.tmpdir());

/** Does a word name a path from a root, rather than from the current directory? */
export const isAbs = (p) => p.startsWith("/") || (WIN && /^(?:\\|[A-Za-z]:)/.test(p));

/** Is `p` the directory `dir`, or inside it? Both absolute; Windows ignores letter case. */
export function isUnder(p, dir) {
  if (WIN) [p, dir] = [p.toLowerCase(), dir.toLowerCase()];
  return p === dir || p.startsWith(dir.endsWith("/") ? dir : `${dir}/`);
}

/** The root an absolute path starts from: "/", "C:/", "//server/share/". */
export function rootOf(abs) {
  return (WIN && /^(?:[A-Za-z]:\/|\/\/[^/]+\/[^/]+\/?)/.exec(abs)?.[0]) || "/";
}

/** The current user's home, written `~`. */
export const expandHome = (p) => String(p).replace(WIN ? /^~(?=$|[\\/])/ : /^~(?=$|\/)/, () => homedir());

/** Join a pattern onto a base directory (absolute path or UNKNOWN); UNKNOWN-led patterns may be absolute. */
export function toAbs(p, base) {
  if (WIN) return winAbs(p, base);
  if (p.startsWith("/")) return normalize(p, "/");
  if (p.startsWith(UNKNOWN)) return normalize(p, "");
  return normalize(`${base}/${p}`, base.startsWith(UNKNOWN) ? "" : "/");
}

function winAbs(word, base) {
  let p = slash(word)
    .replace(/^\/\/[?.]\/UNC\//i, "//")
    .replace(/^\/\/[?.]\//, "")
    .replace(/^\/\/(?:localhost|127\.0\.0\.1|\[?::1\]?)\/([A-Za-z])\$(?=\/|$)/i, "$1:"); // administrative share
  // Git Bash walks ".", ".." and repeated slashes over its own root, where drives and /tmp are
  // directories (/usr/../c/x is /c/x), so that comes first. "//server" is a share, not a repeat.
  if (/^\/(?!\/[^/])/.test(p)) p = normalize(p, "/");
  if (/^\/dev\//.test(p)) return p;
  p = p.replace(DRIVE_MOUNT, "$1:").replace(TMP_MOUNT, () => tmpdir());
  if (p.startsWith(UNKNOWN)) return normalize(p, "");
  let m;
  if ((m = /^\/\/([^/]+)\/([^/]+)(.*)$/s.exec(p))) return normalize(m[3], `//${m[1]}/${m[2]}/`);
  if ((m = /^([A-Za-z]):(\/.*)?$/s.exec(p))) return normalize(m[2] || "", `${m[1].toUpperCase()}:/`);
  if (base.startsWith(UNKNOWN)) return normalize(`${UNKNOWN}/${p}`, "");
  const root = rootOf(base);
  if ((m = /^([A-Za-z]):(.*)$/s.exec(p))) {
    // C:x is relative to the current directory of that drive, which is only known for ours
    const drive = `${m[1].toUpperCase()}:/`;
    return drive === root.toUpperCase() ? winAbs(m[2] || ".", base) : normalize(m[2], drive);
  }
  if (p.startsWith("/")) {
    // /$X/repo may be a drive: what follows can sit under any root
    if (UNKNOWN_MOUNT.test(p)) return normalize(p.replace(UNKNOWN_MOUNT, UNKNOWN), "");
    return normalize(p, root);
  }
  return normalize(`${base.slice(root.length)}/${p}`, root);
}

function normalize(rest, root) {
  const out = [];
  for (let part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length && !out[out.length - 1].includes(UNKNOWN)) out.pop();
      continue;
    }
    // Windows opens `.env.`, `.env ` and `.env::$DATA` as `.env`
    if (WIN) {
      const stream = part.replace(BRACKETED, (m) => "_".repeat(m.length)).indexOf(":");
      part = (stream === -1 ? part : part.slice(0, stream)).replace(/(?<=[^. ])[. ]+$/, "") || part;
    }
    out.push(part);
  }
  return root + out.join("/");
}

/**
 * Where Git Bash takes a relative word that Windows reads as a drive-root folder named like a mount
 * (`../../../c/x`, or `../c/x` after `cd /usr`), or as one whose name is only known at run time: the
 * drive itself. Null otherwise. Which shell runs a command is not known, so the caller judges both
 * readings.
 */
export function gitBashAbs(word, base) {
  if (!WIN || word.startsWith(UNKNOWN) || /^[\\/]/.test(word)) return null;
  const tmp = tmpdir();
  // the folder as Git Bash names it: /tmp/…, or under its own "/"
  const seen = isUnder(base, tmp) ? `C:/tmp${base.slice(tmp.length)}` : base.replace(GIT_ROOT, "C:").replace(/^([A-Za-z]:)$/, "$1/");
  const rooted = /^[A-Za-z]:(\/.*)$/s.exec(winAbs(word, seen))?.[1];
  if (!rooted || ![DRIVE_MOUNT, TMP_MOUNT, UNKNOWN_MOUNT].some((mount) => mount.test(rooted))) return null;
  return winAbs(rooted, base);
}

/** A path given by a tool or a hook (not a shell pattern) as the policy's absolute form. */
export function absolute(p, cwd) {
  if (!WIN) return nodePath.resolve(cwd, p);
  return winAbs(String(p), winAbs(cwd, slash(nodePath.resolve("."))));
}
