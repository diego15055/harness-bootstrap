import { spawn } from "node:child_process";
import { c, changedFiles, isGitRepo, treeFingerprint } from "./util.mjs";
import { componentFor } from "./config.mjs";
import { writeLastVerify } from "./state.mjs";

const BUILTIN_STEPS = new Set(["check", "guard", "eval", "look"]);

function runShell(command, cwd, timeoutSec) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, { cwd, shell: true, env: { ...process.env, CI: process.env.CI || "1", FORCE_COLOR: "0" } });
    let out = "";
    const keep = (d) => {
      out += d.toString();
      if (out.length > 400_000) out = out.slice(-200_000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      out += `\n[harness] timed out after ${timeoutSec}s`;
    }, timeoutSec * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, ms: Date.now() - started, output: out });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, ms: Date.now() - started, output: String(err) });
    });
  });
}

function tail(text, n = 40) {
  const lines = String(text).trimEnd().split("\n");
  return lines.slice(-n).join("\n");
}

/**
 * Run the Definition-of-Done pipeline.
 * builtins: { check: async () => {ok, summary}, guard: async ({changed}) => {ok, summary}, eval: ... }
 */
export async function runVerify(ctx, builtins, opts = {}) {
  const { config } = ctx;
  const steps = opts.fast ? config.verify.fast : config.verify.steps;
  let components = config.components || [];
  if (opts.component) components = components.filter((x) => x.name === opts.component);
  if (opts.changed && isGitRepo(ctx.root)) {
    const changed = changedFiles(ctx.root, opts.base);
    const touched = new Set(changed.map((f) => componentFor(f, config)?.name).filter(Boolean));
    components = components.filter((x) => touched.has(x.name));
  }
  const results = [];
  const log = opts.quiet ? () => {} : (s) => process.stdout.write(s + "\n");
  for (const step of steps) {
    if (BUILTIN_STEPS.has(step)) {
      const r = await builtins[step]({ changed: opts.changed, base: opts.base });
      results.push({ name: step, ok: r.ok, ms: r.ms || 0, summary: r.summary });
      log(`${r.ok ? c.green("✔") : c.red("✖")} ${step.padEnd(10)} ${c.dim(r.summary || "")}`);
      if (!r.ok && r.details && !opts.quiet) log(r.details);
      if (!r.ok && opts.bail) break;
      continue;
    }
    for (const comp of components) {
      const command = comp.commands?.[step];
      if (!command) continue;
      const r = await runShell(command, ctx.root, config.verify.timeoutSec || 1800);
      results.push({ name: step, component: comp.name, ok: r.ok, ms: r.ms, command });
      log(`${r.ok ? c.green("✔") : c.red("✖")} ${`${step}`.padEnd(10)} ${comp.name} ${c.dim(`(${(r.ms / 1000).toFixed(1)}s) ${command}`)}`);
      if (!r.ok && !opts.quiet) log(c.dim(tail(r.output)));
      if (!r.ok && opts.bail) break;
    }
    if (opts.bail && results.some((x) => !x.ok)) break;
  }
  const ok = results.every((x) => x.ok);
  const missing = [];
  for (const comp of components) for (const s of steps) if (!BUILTIN_STEPS.has(s) && !comp.commands?.[s]) missing.push(`${comp.name}:${s}`);
  const record = {
    at: new Date().toISOString(),
    ok,
    fast: Boolean(opts.fast),
    partial: Boolean(opts.component || opts.changed),
    tree: treeFingerprint(ctx.root),
    steps: results.map(({ name, component, ok: sok, ms }) => ({ name, component, ok: sok, ms })),
    missing,
  };
  writeLastVerify(ctx, record);
  if (!opts.quiet) {
    if (missing.length) log(c.dim(`skipped (no command configured): ${missing.join(", ")}`));
    log(`${ok ? c.green("PASS") : c.red("FAIL")} verify — ${results.filter((x) => x.ok).length}/${results.length} steps passed`);
  }
  return { ok, results, record };
}
