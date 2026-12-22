#!/usr/bin/env node
// harness-bootstrap · detect — read-only inventory of a repository.
//
//   node scripts/detect.mjs [--root <dir>] [--format json|text] [--out <file>]
//
// Produces evidence for the interview and for scaffold: languages, workspaces, components with a
// proposed archetype (and the evidence for it), stack, commands, infra, CI, data, tests, quality
// tooling, security signals, docs, existing agent configs, an installed harness, guessed flags
// and a pre-harness maturity score. Never writes to the target repository.
import fs from "node:fs";
import path from "node:path";
import { listFiles, isBootstrapSkill, readText, readJson, exists, isDir, isGitRepo, git, parseArgs, writeFileSafe } from "../engine/lib/util.mjs";
import { extractImports } from "../engine/lib/imports.mjs";

const HARNESS_OWN = /^harness\/(bin|lib|guards|evals|policy|state|ci)\//;
const SKIP_COMPONENT_DIR = /(^|\/)(examples?|samples?|fixtures?|__fixtures__|testdata|test-data|third[_-]party|vendor|node_modules|\.venv|venv|dist|build|out|target|coverage|\.next|\.nuxt|\.turbo|Pods|DerivedData|\.dart_tool|\.gradle|bin|obj)(\/|$)/i;

const LANG_BY_EXT = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  py: "python", go: "go", rs: "rust", java: "java", kt: "kotlin", kts: "kotlin", scala: "scala",
  cs: "csharp", fs: "fsharp", rb: "ruby", php: "php", swift: "swift", m: "objective-c", mm: "objective-c",
  dart: "dart", ex: "elixir", exs: "elixir", erl: "erlang", clj: "clojure", hs: "haskell", lua: "lua",
  c: "c", h: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", ino: "cpp", zig: "zig",
  r: "r", jl: "julia", sql: "sql", tf: "terraform", hcl: "hcl", sh: "shell", bash: "shell", zsh: "shell",
  ps1: "powershell", vue: "vue", svelte: "svelte", astro: "astro", ipynb: "jupyter", gd: "gdscript",
  sol: "solidity", proto: "protobuf", graphql: "graphql", gql: "graphql",
};
const CODE_LANGS = new Set(Object.values(LANG_BY_EXT).filter((l) => !["sql", "terraform", "hcl", "shell", "powershell", "protobuf", "graphql", "jupyter"].includes(l)));

// ── dependency signatures ──────────────────────────────────────────────────────────────────────
const SIG = {
  web: ["react", "react-dom", "vue", "svelte", "@sveltejs/kit", "@angular/core", "solid-js", "preact", "next", "nuxt", "astro", "@remix-run/react", "@builder.io/qwik", "lit", "ember-source", "gatsby", "@tanstack/react-router", "vite"],
  mobile: ["react-native", "expo", "@capacitor/core", "@ionic/react", "@ionic/angular", "nativescript"],
  desktop: ["electron", "@tauri-apps/api", "@tauri-apps/cli", "@electron-forge/cli", "electron-builder", "@neutralinojs/lib"],
  server: ["express", "fastify", "koa", "@nestjs/core", "hono", "@hapi/hapi", "restify", "@trpc/server", "@apollo/server", "graphql-yoga", "elysia", "@adonisjs/core", "sails", "loopback", "@feathersjs/feathers", "fastapi", "flask", "django", "starlette", "aiohttp", "tornado", "sanic", "litestar", "falcon", "bottle", "pyramid", "quart"],
  worker: ["bullmq", "bull", "bee-queue", "agenda", "graphile-worker", "pg-boss", "@temporalio/worker", "inngest", "celery", "rq", "dramatiq", "huey", "arq", "temporalio", "kafkajs", "@confluentinc/kafka-javascript", "amqplib", "sqs-consumer"],
  data: ["dbt-core", "apache-airflow", "dagster", "prefect", "apache-beam", "pyspark", "great-expectations", "luigi", "kedro", "polars", "duckdb", "dlt", "singer-sdk", "meltano"],
  ml: ["torch", "tensorflow", "keras", "scikit-learn", "sklearn", "transformers", "xgboost", "lightgbm", "catboost", "jax", "mlflow", "wandb", "onnx", "onnxruntime", "sentence-transformers", "peft", "datasets", "accelerate", "@tensorflow/tfjs"],
  cliJs: ["commander", "yargs", "oclif", "@oclif/core", "cac", "clipanion", "meow", "citty", "ink"],
  cliPy: ["click", "typer", "fire", "docopt"],
  game: ["phaser", "pixi.js", "three", "babylonjs", "@babylonjs/core", "excalibur", "kaboom", "pygame", "arcade", "pyglet", "bevy", "macroquad", "ggez", "raylib"],
  sql: ["pg", "postgres", "mysql", "mysql2", "sqlite3", "better-sqlite3", "@prisma/client", "prisma", "drizzle-orm", "typeorm", "sequelize", "knex", "kysely", "@mikro-orm/core", "objection", "slonik", "@neondatabase/serverless", "@vercel/postgres", "@libsql/client", "psycopg", "psycopg2", "psycopg2-binary", "asyncpg", "sqlalchemy", "sqlmodel", "django", "peewee", "tortoise-orm", "alembic", "pymysql", "mysqlclient", "aiosqlite", "databases", "gorm.io/gorm", "github.com/jackc/pgx", "github.com/lib/pq", "github.com/jmoiron/sqlx", "entgo.io/ent", "github.com/go-sql-driver/mysql", "diesel", "sqlx", "sea-orm", "tokio-postgres", "rusqlite"],
  mongo: ["mongodb", "mongoose", "pymongo", "motor", "go.mongodb.org/mongo-driver", "mongoengine", "beanie"],
  redis: ["redis", "ioredis", "@upstash/redis", "github.com/redis/go-redis", "aioredis"],
  llm: ["openai", "@anthropic-ai/sdk", "anthropic", "@google/genai", "@google/generative-ai", "google-generativeai", "langchain", "@langchain/core", "langchain-core", "llama-index", "llamaindex", "ai", "@ai-sdk/openai", "@ai-sdk/anthropic", "ollama", "mistralai", "@mistralai/mistralai", "cohere", "cohere-ai", "groq-sdk", "groq", "litellm", "instructor", "dspy-ai", "dspy", "@modelcontextprotocol/sdk", "mcp", "vllm", "github.com/sashabaranov/go-openai", "github.com/anthropics/anthropic-sdk-go", "async-openai"],
  money: ["stripe", "@stripe/stripe-js", "braintree", "@adyen/api-library", "adyen", "@paypal/checkout-server-sdk", "paypalrestsdk", "mercadopago", "pagarme", "@pagarme/pagarme-js", "dinero.js", "currency.js", "big.js", "decimal.js", "py-moneyed", "babel-money", "github.com/stripe/stripe-go", "github.com/shopspring/decimal", "rust_decimal", "plaid", "plaid-python", "chargebee", "@paddle/paddle-node-sdk", "lemonsqueezy", "asaas"],
  events: ["kafkajs", "@confluentinc/kafka-javascript", "amqplib", "nats", "@nats-io/transport-node", "@aws-sdk/client-sqs", "@aws-sdk/client-sns", "@aws-sdk/client-eventbridge", "@google-cloud/pubsub", "@azure/service-bus", "bullmq", "celery", "kombu", "confluent-kafka", "aiokafka", "pika", "aio-pika", "nats-py", "github.com/segmentio/kafka-go", "github.com/IBM/sarama", "github.com/nats-io/nats.go", "github.com/rabbitmq/amqp091-go", "lapin", "rdkafka", "inngest", "@temporalio/client", "temporalio"],
  auth: { oidc: ["next-auth", "@auth/core", "openid-client", "oidc-client-ts", "@auth0/nextjs-auth0", "@auth0/auth0-react", "auth0", "@clerk/nextjs", "@clerk/clerk-sdk-node", "@clerk/backend", "keycloak-js", "@okta/okta-auth-js", "authlib", "python-keycloak", "mozilla-django-oidc", "social-auth-app-django", "github.com/coreos/go-oidc", "@supabase/supabase-js", "@supabase/ssr", "firebase-admin", "firebase", "@azure/msal-node", "@azure/msal-browser", "msal", "better-auth", "lucia", "@workos-inc/node", "stytch"], jwt: ["jsonwebtoken", "jose", "@nestjs/jwt", "passport-jwt", "pyjwt", "python-jose", "djangorestframework-simplejwt", "fastapi-users", "github.com/golang-jwt/jwt", "jsonwebtoken-rs"], session: ["express-session", "cookie-session", "iron-session", "@fastify/session", "passport", "passport-local", "flask-login", "django-allauth", "devise"] },
  publicApi: ["@nestjs/swagger", "swagger-ui-express", "@fastify/swagger", "fastapi", "drf-spectacular", "drf-yasg", "springdoc-openapi", "zod-openapi", "@hono/zod-openapi", "tsoa", "@ts-rest/core", "@grpc/grpc-js", "grpcio"],
};

const TEST_FRAMEWORKS = ["vitest", "jest", "mocha", "ava", "@playwright/test", "playwright", "cypress", "@testing-library/react", "uvu", "tap", "pytest", "hypothesis", "unittest2", "nose2", "rspec", "minitest", "phpunit/phpunit", "pestphp/pest", "junit", "testify", "github.com/stretchr/testify", "detox", "@wdio/cli", "jasmine", "karma", "storybook", "@storybook/react"];
const QUALITY = {
  linters: ["eslint", "@biomejs/biome", "oxlint", "tslint", "standard", "xo", "ruff", "flake8", "pylint", "golangci-lint", "rubocop", "phpstan/phpstan", "squizlabs/php_codesniffer", "stylelint", "ktlint", "detekt", "swiftlint", "clippy"],
  formatters: ["prettier", "@biomejs/biome", "black", "ruff", "dprint", "rustfmt", "gofmt", "ktfmt", "swiftformat", "laravel/pint"],
  typecheck: ["typescript", "mypy", "pyright", "basedpyright", "flow-bin", "vue-tsc", "svelte-check", "pytype", "sorbet"],
  boundaries: ["eslint-plugin-boundaries", "dependency-cruiser", "eslint-plugin-import", "import-linter", "archunit", "com.tngtech.archunit", "@nx/enforce-module-boundaries", "madge", "tach", "pytestarch", "go-arch-lint", "konsist", "arch-go"],
};

// ── helpers ────────────────────────────────────────────────────────────────────────────────────
const posix = path.posix;
const has = (deps, list) => list.filter((d) => deps.has(d));
const uniq = (a) => [...new Set(a.filter(Boolean))];
const readSafe = (root, rel, max = 400_000) => {
  try {
    const st = fs.statSync(path.join(root, rel));
    if (st.size > max) return null;
    return fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    return null;
  }
};

/** Very small TOML reader: [section] headers and key = value / arrays on one or more lines. */
function parseTomlLite(text) {
  const out = {};
  let section = out;
  let sectionName = "";
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const sec = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (sec) {
      sectionName = sec[1].trim();
      section = out[sectionName] = out[sectionName] || {};
      continue;
    }
    const kv = /^("?[^="]+"?)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].replace(/"/g, "").trim();
    let value = kv[2].trim();
    if (value.startsWith("[") && !value.endsWith("]")) {
      while (i + 1 < lines.length) {
        value += " " + lines[++i].replace(/\s+#.*$/, "").trim();
        if (value.trim().endsWith("]")) break;
      }
    }
    if (value.startsWith("{") && !value.endsWith("}")) {
      while (i + 1 < lines.length) {
        value += " " + lines[++i].trim();
        if (value.trim().endsWith("}")) break;
      }
    }
    section[key] = value;
  }
  out.__sections = Object.keys(out).filter((k) => k !== "__sections");
  return out;
}
const tomlStrings = (v) => [...String(v || "").matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] || m[2]);
const pyDepName = (spec) => String(spec).trim().split(/[\s<>=!~;\[(@]/)[0].toLowerCase().replace(/_/g, "-");

function packageManagerFor(root, dir, files) {
  const at = (f) => files.has(dir === "." ? f : `${dir}/${f}`) || files.has(f);
  if (at("pnpm-lock.yaml") || files.has("pnpm-workspace.yaml")) return "pnpm";
  if (at("bun.lockb") || at("bun.lock")) return "bun";
  if (at("yarn.lock")) return "yarn";
  return "npm";
}

// ── manifests → candidate components ──────────────────────────────────────────────────────────
function readNodeManifest(root, rel) {
  const pkg = readJson(path.join(root, rel), null);
  if (!pkg || typeof pkg !== "object") return null;
  const deps = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {}), ...Object.keys(pkg.peerDependencies || {}), ...Object.keys(pkg.optionalDependencies || {})]);
  const runtime = new Set(Object.keys(pkg.dependencies || {}));
  return { kind: "node", pkg, name: pkg.name, deps, runtime, scripts: pkg.scripts || {} };
}

function readPythonManifest(root, dir, files) {
  const at = (f) => (dir === "." ? f : `${dir}/${f}`);
  const deps = new Set();
  let name = null;
  let scripts = {};
  let isPackage = false;
  const tools = new Set();
  const pyproject = files.has(at("pyproject.toml")) ? readSafe(root, at("pyproject.toml")) : null;
  if (pyproject) {
    const t = parseTomlLite(pyproject);
    name = (t.project?.name || t["tool.poetry"]?.name || "").replace(/"/g, "") || null;
    for (const d of tomlStrings(t.project?.dependencies)) deps.add(pyDepName(d));
    for (const s of t.__sections) {
      if (/^project\.optional-dependencies$|^dependency-groups$/.test(s)) for (const v of Object.values(t[s])) for (const d of tomlStrings(v)) deps.add(pyDepName(d));
      if (/^tool\.poetry\.(dev-)?dependencies$|^tool\.poetry\.group\..*\.dependencies$/.test(s)) for (const k of Object.keys(t[s])) deps.add(k.toLowerCase());
      if (s.startsWith("tool.")) tools.add(s.split(".")[1]);
    }
    if (t["project.scripts"] || t["tool.poetry.scripts"]) scripts = { ...(t["project.scripts"] || {}), ...(t["tool.poetry.scripts"] || {}) };
    isPackage = Boolean(t["build-system"]);
  }
  for (const f of [...files].filter((x) => posix.dirname(x) === dir && /^requirements.*\.(txt|in)$/.test(posix.basename(x)))) {
    for (const line of (readSafe(root, f) || "").split(/\r?\n/)) {
      const l = line.replace(/#.*/, "").trim();
      if (l && !l.startsWith("-")) deps.add(pyDepName(l));
    }
  }
  if (files.has(at("Pipfile"))) for (const m of (readSafe(root, at("Pipfile")) || "").matchAll(/^([A-Za-z0-9_.-]+)\s*=/gm)) deps.add(m[1].toLowerCase());
  if (files.has(at("setup.py"))) isPackage = true;
  for (const t of ["ruff.toml", ".ruff.toml", "mypy.ini", ".mypy.ini", "pytest.ini", "tox.ini", ".flake8", "pyrightconfig.json"]) if (files.has(at(t))) tools.add(t.replace(/^\./, "").split(".")[0]);
  return { kind: "python", name, deps, runtime: deps, scripts, isPackage, tools };
}

function readGoManifest(root, rel) {
  const text = readSafe(root, rel) || "";
  const module = /^module\s+(\S+)/m.exec(text)?.[1] || null;
  const deps = new Set([...text.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)\s+v[0-9]/gm)].map((m) => m[1]));
  return { kind: "go", name: module, deps, runtime: deps };
}

function readCargoManifest(root, rel) {
  const t = parseTomlLite(readSafe(root, rel) || "");
  const deps = new Set();
  for (const s of t.__sections) if (/(^|\.)(dev-|build-)?dependencies$/.test(s)) for (const k of Object.keys(t[s])) deps.add(k);
  return { kind: "rust", name: (t.package?.name || "").replace(/"/g, "") || null, deps, runtime: deps, workspace: Boolean(t.workspace), members: tomlStrings(t.workspace?.members) };
}

function readJvmManifest(root, rel) {
  const text = readSafe(root, rel) || "";
  const deps = new Set();
  for (const m of text.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) deps.add(m[1]);
  for (const m of text.matchAll(/["']([\w.-]+):([\w.-]+)(?::[^"']*)?["']/g)) deps.add(m[2]), deps.add(`${m[1]}:${m[2]}`);
  for (const m of text.matchAll(/id\s*\(?\s*["']([\w.-]+)["']/g)) deps.add(m[1]);
  return { kind: rel.endsWith(".kts") || /kotlin/.test(text) ? "kotlin" : "java", name: /<artifactId>([^<]+)<\/artifactId>/.exec(text)?.[1] || null, deps, runtime: deps, text };
}

function readDotnetManifest(root, rel) {
  const text = readSafe(root, rel) || "";
  const deps = new Set([...text.matchAll(/<PackageReference\s+Include="([^"]+)"/g)].map((m) => m[1]));
  const sdk = /<Project\s+Sdk="([^"]+)"/.exec(text)?.[1] || "";
  return { kind: "csharp", name: posix.basename(rel).replace(/\.\w+proj$/, ""), deps, runtime: deps, sdk, text };
}

function readGenericDeps(root, rel, re) {
  const text = readSafe(root, rel) || "";
  return new Set([...text.matchAll(re)].map((m) => m[1]));
}

// ── archetype classification ──────────────────────────────────────────────────────────────────
function classify(cand, ctx) {
  const { files, dirFiles } = ctx;
  const ev = [];
  const scores = {};
  const vote = (arch, weight, why) => {
    scores[arch] = (scores[arch] || 0) + weight;
    ev.push(`${arch}: ${why}`);
  };
  const deps = cand.deps;
  const inDir = (re) => dirFiles(cand.path).some((f) => re.test(f));
  const at = (f) => (cand.path === "." ? f : `${cand.path}/${f}`);

  for (const m of cand.manifests) {
    const d = m.deps || new Set();
    const hit = (list) => has(d, list);
    if (m.inferred && m.kind !== "python") ev.push(`note: no ${m.kind === "node" ? "package.json" : "manifest"} — dependencies inferred from imports`);
    if (m.kind === "node") {
      const web = hit(SIG.web);
      const mobile = hit(SIG.mobile);
      const desktop = hit(SIG.desktop);
      const server = hit(SIG.server);
      const worker = hit(SIG.worker);
      const cli = hit(SIG.cliJs);
      const game = hit(SIG.game);
      if (mobile.length) vote("mobile-app", 6, `depends on ${mobile.join(", ")}`);
      if (desktop.length) vote("desktop-app", 6, `depends on ${desktop.join(", ")}`);
      if (web.length) vote("web-frontend", mobile.length || desktop.length ? 1 : 4, `depends on ${web.slice(0, 3).join(", ")}`);
      if (server.length) vote("backend-service", 4, `depends on ${server.join(", ")}`);
      if (worker.length) vote("worker", server.length ? 1 : 3, `depends on ${worker.join(", ")}`);
      if (game.length) vote("game", 3, `depends on ${game.join(", ")}`);
      if (m.pkg?.bin) vote("cli", 5, "package.json declares bin");
      else if (cli.length) vote("cli", 2, `depends on ${cli.join(", ")}`);
      const isLib = !m.inferred && !m.pkg.private && (m.pkg.exports || m.pkg.main || m.pkg.module || m.pkg.types) && !web.length && !server.length;
      if (isLib) vote("library", 4, "publishable package (exports/main, not private)");
      else if (m.pkg.private && (m.pkg.exports || m.pkg.main) && !web.length && !server.length && !mobile.length && !desktop.length && !m.pkg.bin) vote("library", 2, "internal workspace package exporting modules");
    } else if (m.kind === "python") {
      const server = hit(SIG.server);
      const worker = hit(SIG.worker);
      const data = hit(SIG.data);
      const ml = hit(SIG.ml);
      const cli = hit(SIG.cliPy);
      const game = hit(SIG.game);
      if (server.length) vote("backend-service", 4, `depends on ${server.join(", ")}`);
      if (worker.length) vote("worker", server.length ? 1 : 3, `depends on ${worker.join(", ")}`);
      if (data.length) vote("data-pipeline", 4, `depends on ${data.join(", ")}`);
      if (ml.length) vote("ml-model", server.length ? 2 : 4, `depends on ${ml.slice(0, 4).join(", ")}`);
      if (game.length) vote("game", 3, `depends on ${game.join(", ")}`);
      if (Object.keys(m.scripts || {}).length) vote("cli", cli.length ? 4 : 3, "declares console scripts");
      else if (cli.length) vote("cli", 2, `depends on ${cli.join(", ")}`);
      if (m.isPackage && !server.length && !data.length && !Object.keys(m.scripts || {}).length) vote("library", 3, "has a build-system (installable package)");
      if (m.hasMain && !server.length && !Object.keys(m.scripts || {}).length) vote("cli", 1, "scripts with __main__ entry points");
      if (m.inferred) ev.push("note: no Python manifest — dependencies inferred from imports; add pyproject.toml with pinned versions");
    } else if (m.kind === "go") {
      const goServer = [...d].filter((x) => /gin-gonic\/gin|labstack\/echo|go-chi\/chi|gofiber\/fiber|gorilla\/mux|grpc\/grpc-go|google\.golang\.org\/grpc|connectrpc|twirp|go-kratos|goa\.design/.test(x));
      const goCli = [...d].filter((x) => /spf13\/cobra|urfave\/cli|alecthomas\/kong|peterbourgon\/ff/.test(x));
      const goWorker = [...d].filter((x) => /hibiken\/asynq|riverqueue|temporal|segmentio\/kafka-go|IBM\/sarama|nats\.go|amqp091/.test(x));
      const mains = dirFiles(cand.path).filter((f) => /(^|\/)main\.go$/.test(f));
      if (goServer.length) vote("backend-service", 4, `depends on ${goServer.join(", ")}`);
      if (goWorker.length) vote("worker", goServer.length ? 1 : 3, `depends on ${goWorker.join(", ")}`);
      if (goCli.length) vote("cli", 4, `depends on ${goCli.join(", ")}`);
      if (!mains.length) vote("library", 3, "Go module without a main package");
      else if (!goServer.length && !goCli.length && !goWorker.length) {
        const usesHttp = mains.some((f) => /net\/http/.test(readSafe(ctx.root, f) || ""));
        vote(usesHttp ? "backend-service" : "cli", 2, usesHttp ? "main package uses net/http" : "main package");
      }
      if ([...d].some((x) => /tinygo|periph\.io|machine/.test(x))) vote("embedded", 4, "TinyGo / periph dependencies");
    } else if (m.kind === "rust") {
      const rServer = hit(["actix-web", "axum", "rocket", "warp", "poem", "tonic", "salvo", "tide", "hyper"]);
      const rCli = hit(["clap", "argh", "structopt", "pico-args", "lexopt"]);
      const rEmb = hit(["embedded-hal", "cortex-m", "cortex-m-rt", "esp-hal", "embassy-executor", "rp2040-hal", "stm32f4xx-hal", "nrf52840-hal", "riscv-rt", "defmt"]);
      const rDesk = hit(["tauri", "egui", "eframe", "iced", "slint", "gtk4", "dioxus-desktop"]);
      const rGame = hit(SIG.game);
      if (rEmb.length) vote("embedded", 7, `depends on ${rEmb.join(", ")}`);
      if (rServer.length) vote("backend-service", 4, `depends on ${rServer.join(", ")}`);
      if (rDesk.length) vote("desktop-app", 5, `depends on ${rDesk.join(", ")}`);
      if (rGame.length) vote("game", 5, `depends on ${rGame.join(", ")}`);
      if (rCli.length) vote("cli", 3, `depends on ${rCli.join(", ")}`);
      if (files.has(at("src/lib.rs")) && !files.has(at("src/main.rs"))) vote("library", 3, "src/lib.rs without src/main.rs");
      else if (files.has(at("src/main.rs")) && !rServer.length && !rEmb.length) vote("cli", 1, "src/main.rs");
    } else if (m.kind === "java" || m.kind === "kotlin") {
      const t = m.text || "";
      if (/spring-boot-starter-web|spring-boot-starter-webflux|io\.ktor|quarkus-resteasy|quarkus-rest|micronaut-http-server|io\.javalin|vertx-web|dropwizard|helidon/.test(t)) vote("backend-service", 5, "JVM web framework");
      if (/com\.android\.application/.test(t)) vote("mobile-app", 6, "Android application plugin");
      else if (/com\.android\.library/.test(t)) vote("library", 3, "Android library plugin");
      if (/spring-kafka|spring-boot-starter-amqp|spring-batch|kafka-clients/.test(t)) vote("worker", 2, "JVM messaging/batch dependencies");
      if (/org\.jetbrains\.compose|javafx/.test(t) && !/com\.android/.test(t)) vote("desktop-app", 4, "Compose Desktop / JavaFX");
      if (/spark-core|spark-sql|flink|apache\.beam/.test(t)) vote("data-pipeline", 4, "Spark/Flink/Beam");
      if (/picocli|kotlinx-cli|clikt|jcommander/.test(t)) vote("cli", 3, "JVM CLI library");
      if (/maven-jar-plugin|java-library|maven-publish|`java-library`/.test(t) && !scores["backend-service"]) vote("library", 2, "JVM library publication");
    } else if (m.kind === "csharp") {
      const t = m.text || "";
      if (/Microsoft\.NET\.Sdk\.Web/.test(m.sdk)) vote("backend-service", 5, "Microsoft.NET.Sdk.Web");
      if (/Microsoft\.NET\.Sdk\.Worker/.test(m.sdk)) vote("worker", 5, "Microsoft.NET.Sdk.Worker");
      if (/<UseWPF>true|<UseWindowsForms>true|<UseWinUI>true|Avalonia/.test(t)) vote("desktop-app", 5, "WPF/WinForms/WinUI/Avalonia");
      if (/<UseMaui>true/.test(t)) vote("mobile-app", 5, ".NET MAUI");
      if (/<OutputType>Exe<\/OutputType>/.test(t) && !/Sdk\.Web|Sdk\.Worker/.test(m.sdk)) vote("cli", 2, "OutputType Exe");
      if (/Unity|MonoGame|Godot/.test(t)) vote("game", 5, "game engine reference");
      if (!/<OutputType>/.test(t) && !/Sdk\.(Web|Worker)/.test(m.sdk)) vote("library", 2, "class library project");
    } else if (m.kind === "dart") {
      if (/sdk:\s*flutter/.test(m.text || "")) vote("mobile-app", 6, "Flutter app (pubspec flutter sdk)");
      else vote("library", 2, "Dart package");
    } else if (m.kind === "ruby") {
      if (has(d, ["rails", "sinatra", "hanami", "roda", "grape"]).length) vote("backend-service", 5, "Ruby web framework");
      if (has(d, ["sidekiq", "resque", "good_job", "solid_queue"]).length) vote("worker", 2, "Ruby job framework");
      if (m.gemspec) vote("library", 3, "gemspec");
    } else if (m.kind === "php") {
      if (has(d, ["laravel/framework", "symfony/framework-bundle", "slim/slim", "cakephp/cakephp", "yiisoft/yii2", "laminas/laminas-mvc"]).length) vote("backend-service", 5, "PHP web framework");
      else if (m.pkg?.type === "library") vote("library", 3, "composer library");
    } else if (m.kind === "swift") {
      vote(/\.iOS|\.macOS|UIKit|SwiftUI/.test(m.text || "") ? "mobile-app" : "library", 3, "Swift package");
    } else if (m.kind === "elixir") {
      if (/:phoenix/.test(m.text || "")) vote("backend-service", 5, "Phoenix");
      else vote("library", 2, "Mix project");
    }
  }

  // file-structure signals
  const p = cand.path;
  if (/^(services|apis|backend|server|api)(\/|$)|(^|\/)(api|server|backend|[\w-]+-(api|service|svc))$/.test(p)) vote("backend-service", 2, "conventional service folder");
  if (/^(workers|jobs|consumers)(\/|$)|(^|\/)[\w-]*(worker|consumer|jobs)$/.test(p)) vote("worker", 2, "conventional worker folder");
  if (/^(packages|libs|shared|common)(\/|$)/.test(p)) vote("library", 1, "conventional shared-package folder");
  if (/^(frontend|web|client|ui)(\/|$)|(^|\/)(web|frontend|client|dashboard|admin|site|portal)$/.test(p) && inDir(/\.(tsx|jsx|vue|svelte|html)$/)) vote("web-frontend", 2, "conventional web folder with UI files");
  if (inDir(/(^|\/)(routes|handlers|controllers|endpoints)\/[^/]+\.(ts|js|py|go|rb|php|java|kt|cs)$/) && !scores["web-frontend"]) vote("backend-service", 1, "route/handler/controller files");
  if (files.has(at("project.godot")) || files.has(at("ProjectSettings/ProjectVersion.txt")) || dirFiles(cand.path).some((f) => /\.uproject$/.test(f))) vote("game", 8, "game engine project file");
  if (files.has(at("platformio.ini")) || files.has(at("sdkconfig")) || files.has(at("prj.conf")) || files.has(at("west.yml")) || inDir(/\.ino$/) || inDir(/\.ioc$/)) vote("embedded", 7, "embedded toolchain files (PlatformIO/ESP-IDF/Zephyr/Arduino/STM32Cube)");
  if (files.has(at("CMakeLists.txt")) && /arm-none-eabi|CMAKE_SYSTEM_NAME\s+Generic|zephyr|pico_sdk|idf_component/i.test(readSafe(ctx.root, at("CMakeLists.txt")) || "")) vote("embedded", 6, "cross-compiling CMake");
  if (files.has(at("dbt_project.yml"))) vote("data-pipeline", 8, "dbt_project.yml");
  if (inDir(/(^|\/)dags\/[^/]+\.py$/)) vote("data-pipeline", 3, "Airflow dags/ directory");
  if (inDir(/\.ipynb$/) && !scores["backend-service"]) vote("ml-model", 1, "notebooks");
  if (files.has(at("app.json")) && /"expo"/.test(readSafe(ctx.root, at("app.json")) || "")) vote("mobile-app", 4, "Expo app.json");
  if (inDir(/(^|\/)(ios\/[^/]+\.xcodeproj|android\/app\/build\.gradle(\.kts)?)$/)) vote("mobile-app", 3, "native ios/ or android/ projects");
  if (inDir(/\.xcodeproj\//) && !scores["mobile-app"]) vote("mobile-app", 2, "Xcode project");
  if (files.has(at("tauri.conf.json")) || files.has(at("src-tauri/tauri.conf.json"))) vote("desktop-app", 5, "tauri.conf.json");
  if (files.has(at("index.html")) && (scores["web-frontend"] || 0) > 0) vote("web-frontend", 1, "index.html");
  if (["mkdocs.yml", "docusaurus.config.js", "docusaurus.config.ts", "book.toml", "antora.yml", ".vitepress/config.ts", ".vitepress/config.mts", ".vitepress/config.js", "docs/conf.py", "conf.py"].some((f) => files.has(at(f)))) vote("docs", cand.manifests.length ? 3 : 6, "documentation site generator config");
  if (cand.iac) vote("infra", 8, cand.iac.join(", "));
  // Next/Nuxt/Remix/SvelteKit are full-stack: keep web-frontend but note server code
  const fullstack = has(deps, ["next", "nuxt", "@remix-run/node", "@sveltejs/kit", "@solidjs/start", "astro"]);
  if (fullstack.length && inDir(/(^|\/)(app\/api\/|pages\/api\/|server\/|src\/routes\/.*\+server\.|src\/pages\/api\/)/)) ev.push(`note: full-stack framework with server routes (${fullstack.join(", ")}) — server rules apply via @server only if split into a backend-service component`);

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const archetype = ranked[0]?.[0] || (cand.manifests.length ? "library" : "docs");
  const top = ranked[0]?.[1] || 0;
  const second = ranked[1]?.[1] || 0;
  const confidence = top >= 5 && top - second >= 3 ? "high" : top >= 3 ? "medium" : "low";
  return { archetype, confidence, evidence: ev, alternatives: ranked.slice(1, 3).map(([a]) => a) };
}

function stackOf(cand, ctx) {
  const s = new Set();
  for (const m of cand.manifests) {
    const k = m.kind === "node" ? (m.deps.has("typescript") || ctx.dirFiles(cand.path).some((f) => /\.tsx?$/.test(f)) ? "typescript" : "javascript") : m.kind;
    s.add(k);
  }
  const d = cand.deps;
  const fw = [
    "react", "vue", "svelte", "@angular/core", "next", "nuxt", "astro", "@remix-run/react", "@sveltejs/kit", "solid-js", "react-native", "expo", "electron", "@tauri-apps/api", "express", "fastify", "@nestjs/core", "hono", "koa",
    "fastapi", "django", "flask", "celery", "dbt-core", "apache-airflow", "dagster", "torch", "tensorflow", "scikit-learn", "transformers", "pyspark",
    "tailwindcss", "@prisma/client", "prisma", "drizzle-orm", "typeorm", "sequelize", "sqlalchemy", "alembic", "mongoose", "graphql", "@trpc/server", "zod", "pydantic",
  ];
  for (const f of fw) if (d.has(f)) s.add(f.replace(/^@([^/]+)\/(core|api|react|kit|client)$/, "$1").replace(/^@/, "").replace(/-core$/, ""));
  if (has(d, SIG.sql).length) {
    const text = [...cand.manifests.map((m) => JSON.stringify([...m.deps]))].join(" ");
    if (/\b(pg|postgres|psycopg2?|psycopg2-binary|asyncpg|pgx|lib\/pq|tokio-postgres|@neondatabase\/serverless|@vercel\/postgres|slonik)\b/.test(text) || ctx.postgresHint) s.add("postgres");
    else if (/mysql/.test(text)) s.add("mysql");
    else if (/sqlite|libsql/.test(text)) s.add("sqlite");
    else s.add("sql");
  }
  if (has(d, SIG.llm).length) s.add("llm");
  if (has(d, SIG.mongo).length) s.add("mongodb");
  if (has(d, SIG.redis).length) s.add("redis");
  for (const t of cand.iacStack || []) s.add(t);
  if (ctx.dirFiles(cand.path).some((f) => /(^|\/)(Dockerfile|Containerfile)[^/]*$/.test(f))) s.add("docker");
  return [...s];
}

// ── commands ───────────────────────────────────────────────────────────────────────────────────
function commandsFor(cand, ctx) {
  const cmds = {};
  const prefix = cand.path === "." ? "" : `cd ${cand.path} && `;
  for (const m of cand.manifests) {
    if (m.kind === "node") {
      const pm = packageManagerFor(ctx.root, cand.path, ctx.files);
      const sc = m.scripts || {};
      const run = (script) => {
        if (cand.path === ".") return `${pm} run ${script}`;
        if (ctx.workspaceTool && m.name) {
          if (pm === "pnpm") return `pnpm --filter ${m.name} run ${script}`;
          if (pm === "yarn") return `yarn workspace ${m.name} run ${script}`;
          if (pm === "npm") return `npm run ${script} --workspace ${cand.path}`;
        }
        return `${prefix}${pm} run ${script}`;
      };
      const pick = (...names) => names.find((n) => sc[n] && !/^echo\s/.test(sc[n]) && !/no test specified/.test(sc[n]));
      const lint = pick("lint", "lint:check", "check:lint", "biome:check", "eslint");
      const tc = pick("typecheck", "type-check", "types", "check-types", "tsc", "check:types", "typecheck:all");
      const test = pick("test:ci", "test", "test:unit", "unit");
      const build = pick("build", "compile");
      const fmt = pick("format:check", "fmt:check", "prettier:check", "check:format");
      if (lint) cmds.lint = run(lint);
      if (tc) cmds.typecheck = run(tc);
      else if (m.deps.has("typescript") && ctx.files.has(cand.path === "." ? "tsconfig.json" : `${cand.path}/tsconfig.json`)) cmds.typecheck = `${prefix}npx --no-install tsc --noEmit`;
      if (test) cmds.test = run(test) + (/vitest(?!\s+run)/.test(sc[test]) && !/run/.test(sc[test]) ? " -- --run" : "");
      if (build) cmds.build = run(build);
      if (fmt) cmds.format = run(fmt);
    } else if (m.kind === "python") {
      const runner = ctx.files.has(cand.path === "." ? "uv.lock" : `${cand.path}/uv.lock`) || ctx.files.has("uv.lock") ? "uv run " : ctx.files.has(cand.path === "." ? "poetry.lock" : `${cand.path}/poetry.lock`) ? "poetry run " : "";
      const d = m.deps;
      if (d.has("ruff") || m.tools.has("ruff")) cmds.lint = `${prefix}${runner}ruff check .`;
      else if (d.has("flake8") || m.tools.has("flake8")) cmds.lint = `${prefix}${runner}flake8`;
      if (d.has("mypy") || m.tools.has("mypy")) cmds.typecheck = `${prefix}${runner}mypy .`;
      else if (d.has("pyright") || d.has("basedpyright") || m.tools.has("pyright")) cmds.typecheck = `${prefix}${runner}pyright`;
      if (d.has("pytest") || m.tools.has("pytest") || ctx.dirFiles(cand.path).some((f) => /(^|\/)(test_[^/]+|[^/]+_test)\.py$/.test(f))) cmds.test = `${prefix}${runner}pytest -q`;
      if (d.has("ruff") || m.tools.has("ruff")) cmds.format = `${prefix}${runner}ruff format --check .`;
      else if (d.has("black") || m.tools.has("black")) cmds.format = `${prefix}${runner}black --check .`;
      if (m.isPackage) cmds.build = `${prefix}${runner ? runner.replace(/run $/, "build") : "python -m build"}`.replace("uv build", "uv build").replace("poetry build", "poetry build");
    } else if (m.kind === "go") {
      cmds.lint = ctx.files.has(".golangci.yml") || ctx.files.has(".golangci.yaml") || ctx.files.has(`${cand.path}/.golangci.yml`) ? `${prefix}golangci-lint run ./...` : `${prefix}go vet ./...`;
      cmds.test = `${prefix}go test ./...`;
      cmds.build = `${prefix}go build ./...`;
      cmds.format = `${prefix}test -z "$(gofmt -l .)"`;
    } else if (m.kind === "rust") {
      cmds.lint = `${prefix}cargo clippy --all-targets -- -D warnings`;
      cmds.test = `${prefix}cargo test`;
      cmds.build = `${prefix}cargo build`;
      cmds.format = `${prefix}cargo fmt --check`;
    } else if (m.kind === "java" || m.kind === "kotlin") {
      const gradle = m.file?.includes("gradle");
      const gw = ctx.files.has(cand.path === "." ? "gradlew" : `${cand.path}/gradlew`) ? "./gradlew" : ctx.files.has("gradlew") && cand.path !== "." ? null : "gradle";
      if (gradle) {
        const g = gw || `./gradlew -p ${cand.path}`;
        const p = gw ? prefix : "";
        cmds.lint = `${p}${g} check -x test`;
        cmds.test = `${p}${g} test`;
        cmds.build = `${p}${g} build -x test`;
      } else {
        const mvn = ctx.files.has(cand.path === "." ? "mvnw" : `${cand.path}/mvnw`) ? "./mvnw" : "mvn";
        cmds.test = `${prefix}${mvn} -q test`;
        cmds.build = `${prefix}${mvn} -q -DskipTests package`;
      }
    } else if (m.kind === "csharp") {
      cmds.build = `${prefix}dotnet build --nologo`;
      cmds.test = `${prefix}dotnet test --nologo`;
      cmds.format = `${prefix}dotnet format --verify-no-changes`;
    } else if (m.kind === "dart") {
      const fl = /sdk:\s*flutter/.test(m.text || "");
      cmds.lint = `${prefix}${fl ? "flutter" : "dart"} analyze`;
      cmds.test = `${prefix}${fl ? "flutter" : "dart"} test`;
    } else if (m.kind === "ruby") {
      if (m.deps.has("rubocop")) cmds.lint = `${prefix}bundle exec rubocop`;
      if (m.deps.has("rspec") || m.deps.has("rspec-rails")) cmds.test = `${prefix}bundle exec rspec`;
      else if (m.deps.has("rails")) cmds.test = `${prefix}bin/rails test`;
    } else if (m.kind === "php") {
      const sc = m.pkg?.scripts || {};
      if (sc.test) cmds.test = `${prefix}composer test`;
      else if (m.deps.has("phpunit/phpunit")) cmds.test = `${prefix}vendor/bin/phpunit`;
      if (m.deps.has("phpstan/phpstan")) cmds.typecheck = `${prefix}vendor/bin/phpstan analyse`;
    } else if (m.kind === "swift") {
      cmds.build = `${prefix}swift build`;
      cmds.test = `${prefix}swift test`;
    } else if (m.kind === "elixir") {
      cmds.lint = `${prefix}mix credo --strict`;
      cmds.test = `${prefix}mix test`;
      cmds.build = `${prefix}mix compile --warnings-as-errors`;
      cmds.format = `${prefix}mix format --check-formatted`;
    }
  }
  if (cand.iacStack?.includes("terraform") || cand.iacStack?.includes("opentofu")) {
    const tf = cand.iacStack.includes("opentofu") ? "tofu" : "terraform";
    cmds.format = cmds.format || `${tf} fmt -check -recursive ${cand.path === "." ? "" : cand.path}`.trim();
    if (ctx.files.has(".tflint.hcl") || ctx.files.has(`${cand.path}/.tflint.hcl`)) cmds.lint = cmds.lint || `${prefix}tflint --recursive`;
  }
  if (cand.iacStack?.includes("helm")) for (const ch of cand.charts || []) cmds.lint = cmds.lint ? cmds.lint : `helm lint ${ch}`;
  return cmds;
}

// ── main detection ─────────────────────────────────────────────────────────────────────────────
export function detect(rootArg) {
  const root = path.resolve(rootArg || process.cwd());
  const all = listFiles(root).filter((f) => !HARNESS_OWN.test(f) && !isBootstrapSkill(f));
  const files = new Set(all);
  const byDir = new Map();
  for (const f of all) {
    const d = posix.dirname(f);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(f);
  }
  const dirFilesCache = new Map();
  const dirFiles = (dir) => {
    if (dirFilesCache.has(dir)) return dirFilesCache.get(dir);
    const pre = dir === "." ? "" : dir + "/";
    const list = all.filter((f) => f.startsWith(pre) && !SKIP_COMPONENT_DIR.test(f.slice(pre.length)));
    dirFilesCache.set(dir, list);
    return list;
  };

  // languages
  const langCount = {};
  for (const f of all) {
    const ext = posix.extname(f).slice(1).toLowerCase();
    const l = LANG_BY_EXT[ext];
    if (l && !SKIP_COMPONENT_DIR.test(f)) langCount[l] = (langCount[l] || 0) + 1;
  }
  const codeFiles = Object.entries(langCount).filter(([l]) => CODE_LANGS.has(l)).reduce((s, [, n]) => s + n, 0);
  const languages = Object.entries(langCount)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ id, files: n, share: codeFiles && CODE_LANGS.has(id) ? Math.round((n / codeFiles) * 100) / 100 : null }));

  // workspaces
  const rootPkg = files.has("package.json") ? readJson(path.join(root, "package.json"), {}) : null;
  let workspaceTool = null;
  const workspaceGlobs = [];
  if (files.has("pnpm-workspace.yaml")) {
    workspaceTool = "pnpm";
    for (const m of (readSafe(root, "pnpm-workspace.yaml") || "").matchAll(/^\s*-\s*["']?([^"'\n#]+)["']?/gm)) workspaceGlobs.push(m[1].trim());
  } else if (rootPkg?.workspaces) {
    workspaceTool = files.has("yarn.lock") ? "yarn" : files.has("bun.lockb") || files.has("bun.lock") ? "bun" : "npm";
    workspaceGlobs.push(...(Array.isArray(rootPkg.workspaces) ? rootPkg.workspaces : rootPkg.workspaces.packages || []));
  }
  const monorepoTools = ["turbo.json", "nx.json", "lerna.json", "rush.json", "go.work", "pants.toml", "BUILD.bazel", "WORKSPACE", "MODULE.bazel", "moon.yml", ".moon/workspace.yml"].filter((f) => files.has(f));
  const cargoRoot = files.has("Cargo.toml") ? readCargoManifest(root, "Cargo.toml") : null;
  const gradleRoot = ["settings.gradle", "settings.gradle.kts"].find((f) => files.has(f));
  const gradleMulti = gradleRoot && /include\s*\(?\s*["']/.test(readSafe(root, gradleRoot) || "");
  const mavenMulti = files.has("pom.xml") && /<modules>/.test(readSafe(root, "pom.xml") || "");
  const uvWorkspace = files.has("pyproject.toml") && /\[tool\.uv\.workspace\]/.test(readSafe(root, "pyproject.toml") || "");
  if (!workspaceTool) {
    if (cargoRoot?.workspace) workspaceTool = "cargo";
    else if (files.has("go.work")) workspaceTool = "go-work";
    else if (gradleMulti) workspaceTool = "gradle";
    else if (mavenMulti) workspaceTool = "maven";
    else if (uvWorkspace) workspaceTool = "uv";
    else if (monorepoTools.length) workspaceTool = monorepoTools[0].replace(/\..*$/, "");
  }

  // candidates
  const MANIFESTS = /^(package\.json|pyproject\.toml|setup\.py|requirements\.txt|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|[^/]+\.(csproj|fsproj|vbproj)|composer\.json|Gemfile|[^/]+\.gemspec|pubspec\.yaml|Package\.swift|mix\.exs|deno\.jsonc?|platformio\.ini|project\.godot|dbt_project\.yml|CMakeLists\.txt)$/;
  const candDirs = new Map();
  for (const f of all) {
    const base = posix.basename(f);
    if (!MANIFESTS.test(base)) continue;
    const dir = posix.dirname(f);
    if (SKIP_COMPONENT_DIR.test(dir === "." ? "" : dir + "/")) continue;
    if (base === "CMakeLists.txt" && dir !== "." && files.has(`${posix.dirname(dir)}/CMakeLists.txt`)) continue; // CMake subdirs
    if (/^build\.gradle/.test(base) && /(^|\/)android(\/app)?$/.test(dir)) continue; // RN/Flutter android shells
    if (!candDirs.has(dir)) candDirs.set(dir, []);
    candDirs.get(dir).push(f);
  }
  // IaC roots
  const iacDirs = new Map();
  const addIac = (dir, kind) => {
    if (!iacDirs.has(dir)) iacDirs.set(dir, new Set());
    iacDirs.get(dir).add(kind);
  };
  const topIacDir = (f) => {
    const parts = f.split("/");
    const idx = parts.findIndex((p) => /^(infra|infrastructure|terraform|tf|iac|deploy|deployment|deployments|ops|platform|k8s|kubernetes|helm|charts|manifests|pulumi|cdk)$/i.test(p));
    return idx >= 0 ? parts.slice(0, idx + 1).join("/") : posix.dirname(f);
  };
  let k8sSeen = 0;
  for (const f of all) {
    if (SKIP_COMPONENT_DIR.test(f)) continue;
    if (/\.tf$/.test(f)) addIac(topIacDir(f), files.has(".opentofu-version") || /tofu/.test(f) ? "opentofu" : "terraform");
    else if (/(^|\/)Pulumi\.ya?ml$/.test(f)) addIac(topIacDir(f), "pulumi");
    else if (/(^|\/)cdk\.json$/.test(f)) addIac(topIacDir(f), "cdk");
    else if (/(^|\/)Chart\.ya?ml$/.test(f)) addIac(topIacDir(f), "helm");
    else if (/(^|\/)kustomization\.ya?ml$/.test(f)) addIac(topIacDir(f), "kubernetes");
    else if (/\.bicep$/.test(f)) addIac(topIacDir(f), "bicep");
    else if (/(^|\/)(serverless\.ya?ml|template\.ya?ml|samconfig\.toml)$/.test(f) && /AWSTemplateFormatVersion|Transform:\s*AWS::Serverless|^service:/m.test(readSafe(root, f, 200_000) || "")) addIac(topIacDir(f), "serverless");
    else if (/(^|\/)(k8s|kubernetes|manifests|deploy)\/.*\.ya?ml$/.test(f) && k8sSeen < 400) {
      k8sSeen++;
      if (/^\s*apiVersion:\s*\S+[\s\S]*^\s*kind:\s*\S+/m.test(readSafe(root, f, 200_000) || "")) addIac(topIacDir(f), "kubernetes");
    }
  }
  // merge IaC into nearest candidate or create infra candidates
  const cands = [];
  for (const [dir, mf] of candDirs) cands.push({ path: dir, manifestFiles: mf });
  for (const [dir, kinds] of iacDirs) {
    const host = cands.find((c) => c.path === dir);
    const stack = [...kinds];
    if (host && !host.manifestFiles.some((f) => /package\.json$/.test(f) && /pulumi|cdk/.test(stack.join()))) {
      host.iacStack = stack;
      host.iac = stack.map((k) => `${k} files`);
    } else if (host) {
      host.iacStack = stack;
      host.iac = stack.map((k) => `${k} project`);
    } else cands.push({ path: dir, manifestFiles: [], iacStack: stack, iac: stack.map((k) => `${k} files`), charts: all.filter((f) => f.startsWith(dir + "/") && /Chart\.ya?ml$/.test(f)).map((f) => posix.dirname(f)) });
  }
  // docs sites without manifests
  for (const f of all) {
    if (/(^|\/)(mkdocs\.yml|book\.toml|antora\.yml)$/.test(f) && !SKIP_COMPONENT_DIR.test(f)) {
      const dir = posix.dirname(f);
      if (!cands.some((c) => c.path === dir)) cands.push({ path: dir, manifestFiles: [] });
    }
  }

  // conventional monorepo folders with code but no manifest (e.g. services/booking with only .ts files)
  const isCode = (f) => CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)]);
  const conventional = new Map();
  for (const f of all) {
    const m = /^((?:apps|services|packages|libs|modules|functions|workers|lambdas|cmd|crates|projects)\/[^/]+)\//.exec(f);
    if (m && isCode(f) && !SKIP_COMPONENT_DIR.test(f)) conventional.set(m[1], (conventional.get(m[1]) || 0) + 1);
  }
  for (const [dir, n] of conventional) {
    if (n >= 3 && !cands.some((c) => c.path === dir || dir.startsWith(c.path + "/") || c.path.startsWith(dir + "/"))) cands.push({ path: dir, manifestFiles: [], noManifest: true });
  }

  // sources but no manifest at all: one root component
  if (!cands.length && all.some((f) => CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)]) && !SKIP_COMPONENT_DIR.test(f))) cands.push({ path: ".", manifestFiles: [] });

  // read manifests
  for (const c of cands) {
    c.manifests = [];
    const dirSet = new Set(c.manifestFiles.map((f) => posix.basename(f)));
    for (const f of c.manifestFiles) {
      const base = posix.basename(f);
      let m = null;
      if (base === "package.json") m = readNodeManifest(root, f);
      else if (/^(go\.mod)$/.test(base)) m = readGoManifest(root, f);
      else if (base === "Cargo.toml") m = readCargoManifest(root, f);
      else if (/^(pom\.xml|build\.gradle(\.kts)?)$/.test(base)) m = { ...readJvmManifest(root, f), file: f };
      else if (/\.(cs|fs|vb)proj$/.test(base)) m = readDotnetManifest(root, f);
      else if (base === "pubspec.yaml") {
        const text = readSafe(root, f) || "";
        m = { kind: "dart", name: /^name:\s*(\S+)/m.exec(text)?.[1], deps: new Set([...text.matchAll(/^\s{2}([a-z0-9_]+):/gm)].map((x) => x[1])), text };
      } else if (base === "Gemfile" || /\.gemspec$/.test(base)) m = { kind: "ruby", name: null, deps: readGenericDeps(root, f, /^\s*(?:gem|spec\.add_(?:development_)?dependency)\s+["']([^"']+)["']/gm), gemspec: /\.gemspec$/.test(base) };
      else if (base === "composer.json") {
        const pkg = readJson(path.join(root, f), {}) || {};
        m = { kind: "php", name: pkg.name, pkg, deps: new Set([...Object.keys(pkg.require || {}), ...Object.keys(pkg["require-dev"] || {})]) };
      } else if (base === "Package.swift") m = { kind: "swift", name: null, deps: new Set(), text: readSafe(root, f) };
      else if (base === "mix.exs") m = { kind: "elixir", name: null, deps: readGenericDeps(root, f, /\{:(\w+),/g), text: readSafe(root, f) };
      else if (/^(pyproject\.toml|setup\.py|requirements\.txt|Pipfile)$/.test(base)) {
        if (c.manifests.some((x) => x.kind === "python")) continue;
        m = readPythonManifest(root, c.path, files);
      } else if (/^deno\.jsonc?$/.test(base)) m = { kind: "node", name: null, pkg: {}, deps: new Set(), runtime: new Set(), scripts: (readJson(path.join(root, f), {}) || {}).tasks || {} };
      if (m) c.manifests.push(m);
    }
    void dirSet;
    c.deps = new Set(c.manifests.flatMap((m) => [...(m.deps || [])]));
    c.name = c.manifests.find((m) => m.name)?.name || null;
  }

  // Sources without a manifest (or with an empty one): infer dependencies from imports
  for (const c of cands) {
    if (c.deps.size) continue;
    const code = dirFiles(c.path).filter(isCode).slice(0, 300);
    if (!code.length) continue;
    const langs = new Set(code.map((f) => LANG_BY_EXT[posix.extname(f).slice(1)]));
    const kind = langs.has("python") ? "python" : langs.has("typescript") || langs.has("javascript") ? "node" : langs.has("go") ? "go" : [...langs][0];
    let m = c.manifests.find((x) => x.kind === kind);
    if (!m) {
      m = { kind, name: null, pkg: {}, deps: new Set(), runtime: new Set(), scripts: {}, isPackage: false, tools: new Set(), inferred: true };
      c.manifests.push(m);
    }
    for (const f of code) {
      const t = readSafe(root, f, 300_000) || "";
      for (const imp of extractImports(f, t)) {
        const spec = imp.spec;
        if (!spec || spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("node:")) continue;
        let name = spec;
        if (imp.lang === "python") name = spec.split(".")[0].toLowerCase().replace(/_/g, "-");
        else if (imp.lang === "javascript" || imp.lang === "typescript") name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
        m.deps.add(name);
      }
      if (/if\s+__name__\s*==\s*["']__main__["']/.test(t)) m.hasMain = true;
    }
    if (m.deps.has("sklearn")) m.deps.add("scikit-learn");
    for (const d of m.deps) c.deps.add(d);
  }


  // drop the root when it is only a workspace shell
  const rootCand = cands.find((c) => c.path === ".");
  const nonRoot = cands.filter((c) => c.path !== ".");
  if (rootCand && nonRoot.length) {
    const rootHasSource = all.some((f) => /^(src|app|lib|cmd|internal|pkg)\//.test(f) && LANG_BY_EXT[posix.extname(f).slice(1)] && CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)]));
    const shell = workspaceTool || rootPkg?.private || cargoRoot?.workspace || gradleMulti || mavenMulti || uvWorkspace;
    if (shell && !rootHasSource) cands.splice(cands.indexOf(rootCand), 1);
    else rootCand.rootHasSource = rootHasSource;
  }
  // nested candidates inside a non-root candidate are folded into it (e.g. app/ios, service/scripts)
  cands.sort((a, b) => a.path.length - b.path.length);
  const kept = [];
  for (const c of cands) {
    const parent = kept.find((k) => k.path !== "." && (c.path + "/").startsWith(k.path + "/") && k.path !== c.path);
    if (parent && !workspaceTool) {
      for (const m of c.manifests) parent.manifests.push(m);
      for (const d of c.deps) parent.deps.add(d);
      if (c.iacStack) parent.iacStack = uniq([...(parent.iacStack || []), ...c.iacStack]);
      continue;
    }
    kept.push(c);
  }

  // classify
  const ctx = { root, files, dirFiles, workspaceTool, postgresHint: all.some((f) => /\.sql$/.test(f)) && all.some((f) => /postgres/i.test(f)) };
  const usedNames = new Set();
  const components = kept.map((c) => {
    const cls = classify(c, ctx);
    let name = (c.name || (c.path === "." ? posix.basename(root) : posix.basename(c.path))).replace(/^@[^/]+\//, "").replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase().replace(/^-+|-+$/g, "") || "app";
    if (usedNames.has(name)) name = `${name}-${posix.basename(posix.dirname(c.path)) || "x"}`;
    usedNames.add(name);
    return {
      name,
      path: c.path,
      archetype: cls.archetype,
      confidence: cls.confidence,
      alternatives: cls.alternatives,
      evidence: cls.evidence.slice(0, 8),
      stack: stackOf(c, ctx),
      packageNames: uniq(c.manifests.map((m) => (m.kind === "node" || m.kind === "go" || m.kind === "python" || m.kind === "rust" || m.kind === "php" || m.kind === "dart") && m.name)),
      commands: commandsFor(c, ctx),
      dependsOn: [],
      sourceFiles: dirFiles(c.path).filter((f) => CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)])).length,
      suggestedLayers: suggestLayers(c, dirFiles, cls.archetype),
      _deps: c.deps,
    };
  });
  // dependsOn via package names (JS workspaces, Go modules, Python, Rust path deps)
  for (const comp of components) {
    for (const other of components) {
      if (other === comp) continue;
      if (other.packageNames.some((n) => comp._deps.has(n) || [...comp._deps].some((d) => d.startsWith(n + "/")))) comp.dependsOn.push(other.name);
    }
  }
  // dependsOn via relative imports that cross into another component (bounded sample)
  const compOfPath = (p) => components.filter((c) => c.path === "." || p === c.path || p.startsWith(c.path + "/")).sort((a, b) => b.path.length - a.path.length)[0];
  for (const comp of components) {
    const code = dirFiles(comp.path).filter((f) => isCode(f)).slice(0, 300);
    const deps = new Set(comp.dependsOn);
    for (const f of code) {
      const t = readSafe(root, f, 300_000);
      if (!t) continue;
      for (const imp of extractImports(f, t)) {
        if (!imp.spec?.startsWith(".")) continue;
        if (imp.lang === "python") continue;
        const target = posix.normalize(posix.join(posix.dirname(f), imp.spec));
        const other = compOfPath(target);
        if (other && other !== comp && other.path !== ".") deps.add(other.name);
      }
    }
    comp.dependsOn = [...deps];
  }
  for (const comp of components) delete comp._deps;

  // infra, CI, data, tests, quality, security, docs, agents
  const allDeps = new Set(kept.flatMap((c) => [...c.deps]));
  const ciFiles = all.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.ya?ml$|^\.circleci\/config\.ya?ml$|^azure-pipelines\.ya?ml$|^Jenkinsfile$|^\.buildkite\/|^bitbucket-pipelines\.ya?ml$|^\.drone\.ya?ml$|^\.woodpecker/.test(f));
  const ciText = ciFiles.slice(0, 40).map((f) => readSafe(root, f, 200_000) || "").join("\n");
  const ci = {
    providers: uniq(ciFiles.map((f) => (f.startsWith(".github/") ? "github-actions" : f.startsWith(".gitlab") ? "gitlab" : f.startsWith(".circleci") ? "circleci" : /azure/.test(f) ? "azure-pipelines" : /Jenkins/.test(f) ? "jenkins" : /buildkite/.test(f) ? "buildkite" : /bitbucket/.test(f) ? "bitbucket" : "other"))),
    files: ciFiles,
    runsTests: /\b(test|pytest|vitest|jest|go test|cargo test|mvn|gradle|rspec|phpunit)\b/.test(ciText),
    runsLint: /\b(lint|eslint|ruff|golangci|clippy|rubocop|biome)\b/.test(ciText),
    securityScans: uniq([..."codeql gitleaks trufflehog semgrep trivy grype snyk osv-scanner dependency-review zizmor checkov tfsec kics bandit gosec scorecard".split(" ")].filter((t) => new RegExp(t, "i").test(ciText))),
    harnessJob: /harness\.mjs\s+verify/.test(ciText),
    actionsPinned: ciFiles.length ? !/uses:\s*[^\s@]+@(?![0-9a-f]{40})/.test(ciText) : null,
  };
  const migrationDirs = uniq(all.filter((f) => /(^|\/)(migrations?|db\/migrate|alembic\/versions|flyway|liquibase|prisma\/migrations)\//.test(f) && !SKIP_COMPONENT_DIR.test(f)).map((f) => f.replace(/((?:^|\/)(?:migrations?|db\/migrate|alembic\/versions|flyway|liquibase|prisma\/migrations))\/.*$/, "$1")));
  const testFiles = all.filter((f) => /(\.|_)(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|(^|\/)(__tests__|tests?|spec)\//.test(f) && LANG_BY_EXT[posix.extname(f).slice(1)] && !SKIP_COMPONENT_DIR.test(f));
  const sourceCount = all.filter((f) => CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)]) && !SKIP_COMPONENT_DIR.test(f)).length;
  const configHas = (re) => all.some((f) => re.test(f));
  const quality = {
    linters: uniq([...has(allDeps, QUALITY.linters), configHas(/(^|\/)(\.eslintrc[^/]*|eslint\.config\.[cm]?[jt]s)$/) && "eslint", configHas(/(^|\/)biome\.jsonc?$/) && "biome", configHas(/(^|\/)(ruff\.toml|\.ruff\.toml)$/) && "ruff", configHas(/(^|\/)\.golangci\.ya?ml$/) && "golangci-lint", configHas(/(^|\/)\.rubocop\.yml$/) && "rubocop", configHas(/(^|\/)\.stylelintrc/) && "stylelint", configHas(/(^|\/)\.tflint\.hcl$/) && "tflint"]),
    formatters: uniq([...has(allDeps, QUALITY.formatters), configHas(/(^|\/)\.prettierrc/) && "prettier", configHas(/(^|\/)\.editorconfig$/) && "editorconfig", configHas(/(^|\/)rustfmt\.toml$/) && "rustfmt"]),
    typecheck: uniq([...has(allDeps, QUALITY.typecheck), configHas(/(^|\/)tsconfig[^/]*\.json$/) && "typescript", configHas(/(^|\/)mypy\.ini$/) && "mypy"]),
    boundaries: uniq([...has(allDeps, QUALITY.boundaries), configHas(/(^|\/)\.dependency-cruiser\.[cm]?js$/) && "dependency-cruiser", configHas(/(^|\/)\.importlinter$/) && "import-linter"]),
    gitHooks: uniq([configHas(/^\.husky\//) && "husky", configHas(/^lefthook\.ya?ml$|^\.lefthook\.ya?ml$/) && "lefthook", configHas(/^\.pre-commit-config\.ya?ml$/) && "pre-commit", configHas(/^\.githooks\//) && "githooks", allDeps.has("simple-git-hooks") && "simple-git-hooks"]),
    coverage: configHas(/(^|\/)(\.nycrc|codecov\.ya?ml|\.coveragerc|jest\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s)$/) || /coverage/.test(ciText),
  };
  const testFrameworks = uniq(has(allDeps, TEST_FRAMEWORKS).concat(configHas(/(^|\/)(pytest\.ini|conftest\.py)$/) ? ["pytest"] : []).concat(configHas(/_test\.go$/) ? ["go test"] : []));

  // light content scan for flags (bounded)
  const scanFiles = all.filter((f) => CODE_LANGS.has(LANG_BY_EXT[posix.extname(f).slice(1)]) && !SKIP_COMPONENT_DIR.test(f) && !testFiles.includes(f)).slice(0, 4000);
  const hits = { tenant: new Set(), money: new Set(), pii: new Set(), forUpdate: new Set(), llm: new Set() };
  for (const f of scanFiles) {
    const t = readSafe(root, f, 300_000);
    if (!t) continue;
    if (/\b(tenant_?id|tenantId|organization_?id|organizationId|org_?id|orgId|workspace_?id|workspaceId|account_?id)\b/.test(t)) hits.tenant.add(f);
    if (/\b(amount|price|currency|invoice|payment|ledger|balance|refund|payout)\w*\b/i.test(t) && /\b(currency|cents|minor_?units|decimal|BigDecimal|Decimal)\b/.test(t)) hits.money.add(f);
    if (/\b(email|phone|cpf|cnpj|ssn|date_?of_?birth|birth_?date|dob|address|passport|national_?id|tax_?id)\b/i.test(t)) hits.pii.add(f);
    if (/FOR\s+UPDATE|SKIP\s+LOCKED|pg_advisory|SERIALIZABLE|optimistic|version\s*=\s*version\s*\+\s*1|@Version\b|select_for_update/i.test(t)) hits.forUpdate.add(f);
    if (/api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis|chat\.completions|messages\.create\(/.test(t)) hits.llm.add(f);
  }
  const authKind = Object.entries(SIG.auth).find(([, list]) => has(allDeps, list).length)?.[0] || (allDeps.has("django") ? "session" : null);
  const apiSpecs = all.filter((f) => /(^|\/)(openapi|swagger)[^/]*\.(ya?ml|json)$|\.proto$|(^|\/)schema\.graphql$|asyncapi[^/]*\.ya?ml$/.test(f) && !SKIP_COMPONENT_DIR.test(f));
  const archetypes = new Set(components.map((c) => c.archetype));
  const sqlDeps = has(allDeps, SIG.sql);
  const flag = (value, evidence) => ({ value, evidence });
  const flags = {
    sql: flag(sqlDeps.length > 0 || migrationDirs.length > 0, uniq([...sqlDeps.slice(0, 5), ...migrationDirs.slice(0, 3)])),
    multiTenant: flag(hits.tenant.size >= 3, [`${hits.tenant.size} source file(s) reference tenant/org/workspace ids`, ...[...hits.tenant].slice(0, 3)]),
    money: flag(has(allDeps, SIG.money).length > 0 || hits.money.size >= 3, uniq([...has(allDeps, SIG.money), `${hits.money.size} file(s) handle amounts with currency/decimal`])),
    pii: flag(hits.pii.size >= 3 || Boolean(authKind), [`${hits.pii.size} source file(s) reference personal-data fields`, authKind && `authentication (${authKind}) implies user accounts`].filter(Boolean)),
    llm: flag(has(allDeps, SIG.llm).length > 0 || hits.llm.size > 0, uniq([...has(allDeps, SIG.llm), ...[...hits.llm].slice(0, 2)])),
    auth: flag(authKind || "none", has(allDeps, [...SIG.auth.oidc, ...SIG.auth.jwt, ...SIG.auth.session])),
    events: flag(has(allDeps, SIG.events).length > 0 || archetypes.has("worker"), has(allDeps, SIG.events)),
    concurrency: flag(hits.forUpdate.size > 0 || archetypes.has("worker") || has(allDeps, SIG.events).length > 0, [`${hits.forUpdate.size} file(s) with locking/optimistic concurrency`, archetypes.has("worker") && "worker component"].filter(Boolean)),
    publicApi: flag(apiSpecs.length > 0 || archetypes.has("library"), [...apiSpecs.slice(0, 3), archetypes.has("library") && "library component"].filter(Boolean)),
    compliance: flag([], ["not detectable — ask (LGPD, GDPR, HIPAA, PCI DSS, SOC 2, ISO 27001…)"]),
  };

  const docs = {
    readme: all.find((f) => /^readme(\.\w+)?$/i.test(f)) || null,
    architecture: all.find((f) => /(^|\/)ARCHITECTURE\.md$/i.test(f)) || null,
    adrDir: uniq(all.filter((f) => /(^|\/)(adr|adrs|decisions|architecture\/decisions)\/\d{3,4}[-_]/i.test(f)).map((f) => posix.dirname(f)))[0] || null,
    adrCount: all.filter((f) => /(^|\/)(adr|adrs|decisions)\/\d{3,4}[-_]/i.test(f)).length,
    contributing: all.find((f) => /^(\.github\/)?CONTRIBUTING\.md$/i.test(f)) || null,
    changelog: all.find((f) => /^CHANGELOG\.md$/i.test(f)) || null,
    security: all.find((f) => /^(\.github\/)?SECURITY\.md$/i.test(f)) || null,
    codeowners: all.find((f) => /^(\.github\/|docs\/)?CODEOWNERS$/.test(f)) || null,
    progress: all.find((f) => /(^|\/)PROGRESS\.md$/i.test(f)) || null,
    plans: all.some((f) => /^docs\/plans\//.test(f)),
  };
  const agentFiles = {
    "AGENTS.md (open standard)": ["AGENTS.md"],
    claude: ["CLAUDE.md", ".claude/"],
    codex: [".codex/"],
    gemini: ["GEMINI.md", ".gemini/"],
    antigravity: [".agents/"],
    cursor: [".cursorrules", ".cursor/"],
    copilot: [".github/copilot-instructions.md", ".github/instructions/", ".github/hooks/", ".github/skills/"],
    windsurf: [".windsurfrules", ".windsurf/"],
    devin: [".devin/"],
    kiro: [".kiro/"],
    cline: [".clinerules", ".cline/"],
    roo: [".roo/", ".roorules"],
    aider: [".aider.conf.yml", "CONVENTIONS.md"],
    junie: [".junie/"],
    droid: [".factory/"],
    opencode: ["opencode.json", ".opencode/"],
    zed: [".rules"],
    goose: [".goosehints"],
  };
  const agentsFound = [];
  for (const [agent, pats] of Object.entries(agentFiles)) {
    const found = all.filter((f) => pats.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)));
    if (found.length) agentsFound.push({ agent, files: found.slice(0, 12), count: found.length });
  }
  const harnessVersion = readText(path.join(root, "harness/VERSION"));
  const legacyHarness = !harnessVersion && !exists(path.join(root, "harness/config.json")) && (exists(path.join(root, "harness/bin")) || isDir(path.join(root, "harness/guards")));
  const harness = {
    installed: Boolean(harnessVersion) || exists(path.join(root, "harness/config.json")),
    version: harnessVersion ? harnessVersion.trim() : null,
    legacy: legacyHarness,
    projectGuards: isDir(path.join(root, "harness/guards")) ? fs.readdirSync(path.join(root, "harness/guards")).filter((f) => f.endsWith(".mjs")) : [],
  };

  const envFiles = all.filter((f) => /(^|\/)\.env(\.[^/]*)?$/.test(f) && !/\.(example|sample|template|dist)$/.test(f));
  const security = {
    envFilesCommitted: envFiles,
    keyFiles: all.filter((f) => /\.(pem|key|p12|pfx|jks|keystore)$|(^|\/)id_(rsa|ed25519|ecdsa)$/.test(f) && !SKIP_COMPONENT_DIR.test(f)).slice(0, 20),
    dependencyUpdates: uniq([files.has(".github/dependabot.yml") && "dependabot", (files.has("renovate.json") || files.has(".github/renovate.json") || files.has("renovate.json5") || (rootPkg && rootPkg.renovate)) && "renovate"]),
    securityPolicy: Boolean(docs.security),
    codeowners: Boolean(docs.codeowners),
    scans: ci.securityScans,
    lockfiles: all.filter((f) => /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|uv\.lock|Pipfile\.lock|go\.sum|Cargo\.lock|Gemfile\.lock|composer\.lock|packages\.lock\.json|pubspec\.lock|gradle\.lockfile)$/.test(f)).length,
  };

  // git
  const gitInfo = { repo: isGitRepo(root) };
  if (gitInfo.repo) {
    gitInfo.branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim() || null;
    gitInfo.commits = Number(git(root, ["rev-list", "--count", "HEAD"])?.trim() || 0);
    gitInfo.dirty = Boolean(git(root, ["status", "--porcelain"])?.trim());
    gitInfo.hooksPath = git(root, ["config", "--get", "core.hooksPath"])?.trim() || null;
    gitInfo.defaultBranch = (git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]) || "").trim().replace(/^origin\//, "") || null;
  }

  // maturity (pre-harness, 0–4 per dimension)
  const score = (...checks) => checks.filter(Boolean).length;
  const maturity = {
    context: score(Boolean(docs.readme), agentsFound.length > 0, Boolean(docs.architecture), agentsFound.some((a) => a.files.some((f) => /rules\/|instructions\/|steering\//.test(f)))),
    constraints: score(quality.linters.length > 0, quality.typecheck.length > 0, quality.formatters.length > 0, quality.boundaries.length > 0),
    feedback: score(testFiles.length > 0, sourceCount > 0 && testFiles.length / sourceCount >= 0.15, ci.runsTests, quality.coverage),
    enforcement: score(ci.files.length > 0, quality.gitHooks.length > 0, agentsFound.some((a) => a.files.some((f) => /hooks|settings\.json$/.test(f))), security.codeowners),
    memory: score(docs.adrCount > 0, Boolean(docs.progress || docs.changelog), docs.plans, Boolean(docs.contributing)),
    security: score(security.securityPolicy, security.dependencyUpdates.length > 0, ci.securityScans.length > 0, envFiles.length === 0 && security.keyFiles.length === 0),
  };
  maturity.overall = Math.round((Object.values(maturity).reduce((s, n) => s + n, 0) / 24) * 100) / 100;

  // recommendations
  const rec = [];
  const greenfield = sourceCount <= 3 && components.length === 0;
  if (greenfield) rec.push("Greenfield: no source code found — run the full interview (references/interview.md) before scaffolding.");
  if (harness.installed) rec.push(`A harness is already installed (${harness.version || "unknown version"}): use upgrade or audit mode, never a fresh scaffold.`);
  if (harness.legacy) rec.push(`A hand-made or legacy harness/ directory exists (${harness.projectGuards.length} guard file(s)): migrate mode — keep its guards as project guards, port them to the guard API, never delete them silently.`);
  for (const comp of components.filter((c) => c.confidence === "low")) rec.push(`Confirm archetype of "${comp.name}" (${comp.path}): guessed ${comp.archetype}${comp.alternatives.length ? `, alternatives ${comp.alternatives.join(", ")}` : ""}.`);
  if (envFiles.length) rec.push(`Committed env files (${envFiles.slice(0, 3).join(", ")}): rotate any real secrets, remove from git, add to .gitignore.`);
  if (security.keyFiles.length) rec.push(`Key/certificate files in the repository (${security.keyFiles.slice(0, 3).join(", ")}): verify they are not private keys.`);
  if (!ci.files.length) rec.push("No CI detected: the harness CI job is the source of truth for enforcement — add it.");
  if (ci.files.length && ci.actionsPinned === false) rec.push("CI actions are not pinned to commit SHAs (ci-hardening guard will report them).");
  if (!testFiles.length && sourceCount) rec.push("No tests detected: feedback loop is weak — start with tests for the riskiest domain paths.");
  if (!quality.typecheck.length && languages.some((l) => ["javascript", "python"].includes(l.id) && (l.share || 0) >= 0.3)) rec.push("Dynamic language without a type checker: consider TypeScript strict / mypy or pyright.");
  if (components.length > 1 && !quality.boundaries.length) rec.push("Multiple components without boundary enforcement: declare dependsOn so the boundaries guard enforces it.");
  if (agentsFound.some((a) => a.agent === "cursor" && a.files.includes(".cursorrules"))) rec.push("Legacy .cursorrules found: migrate its content into harness rules; Zed and others read only one instruction file.");
  if (agentsFound.some((a) => a.agent === "roo")) rec.push("Roo Code configuration found: Roo Code was discontinued — migrate its rules into the harness.");
  if (gitInfo.hooksPath && gitInfo.hooksPath !== ".githooks") rec.push(`git core.hooksPath is "${gitInfo.hooksPath}": integrate harness checks into the existing hook manager instead of replacing it.`);

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    root,
    greenfield,
    git: gitInfo,
    files: { total: all.length, source: sourceCount, tests: testFiles.length },
    languages,
    workspaces: { tool: workspaceTool, globs: workspaceGlobs, monorepoTools },
    components,
    infra: { iac: [...iacDirs].map(([dir, kinds]) => ({ path: dir, kinds: [...kinds] })), containers: all.filter((f) => /(^|\/)(Dockerfile|Containerfile)[^/]*$|(^|\/)(docker-)?compose[^/]*\.ya?ml$/.test(f) && !SKIP_COMPONENT_DIR.test(f)).slice(0, 30) },
    ci,
    data: { migrations: migrationDirs, apiSpecs: apiSpecs.slice(0, 20), datastores: uniq(components.flatMap((c) => c.stack.filter((s) => ["postgres", "mysql", "sqlite", "sql", "mongodb", "redis"].includes(s)))) },
    tests: { frameworks: testFrameworks, files: testFiles.length, ratio: sourceCount ? Math.round((testFiles.length / sourceCount) * 100) / 100 : 0 },
    quality,
    security,
    docs,
    agents: agentsFound,
    harness,
    flags,
    maturity,
    recommendations: rec,
  };
}

export function renderText(inv) {
  const L = [];
  const dims = ["context", "constraints", "feedback", "enforcement", "memory", "security"];
  L.push(`# Repository inventory — ${posix.basename(inv.root)}`);
  L.push(`${inv.greenfield ? "GREENFIELD (no source code)" : `${inv.files.source} source files, ${inv.files.tests} test files`} · git: ${inv.git.repo ? `${inv.git.branch} (${inv.git.commits} commits${inv.git.dirty ? ", dirty" : ""})` : "not a repository"}`);
  if (inv.languages.length) L.push(`Languages: ${inv.languages.slice(0, 6).map((l) => `${l.id} ${l.files}`).join(" · ")}`);
  if (inv.workspaces.tool) L.push(`Workspace: ${inv.workspaces.tool}${inv.workspaces.globs.length ? ` (${inv.workspaces.globs.join(", ")})` : ""}`);
  L.push("");
  L.push("## Components (proposed)");
  for (const c of inv.components) {
    L.push(`- ${c.name} · ${c.path} · ${c.archetype} [${c.confidence}] · ${c.stack.join(", ") || "-"}${c.dependsOn.length ? ` · dependsOn ${c.dependsOn.join(", ")}` : ""}`);
    L.push(`  evidence: ${c.evidence.slice(0, 3).join("; ") || "-"}`);
    const cmds = Object.entries(c.commands);
    if (cmds.length) L.push(`  commands: ${cmds.map(([k, v]) => `${k}=\`${v}\``).join(" · ")}`);
    if (c.suggestedLayers) L.push(`  layers: ${c.suggestedLayers.map((l) => `${l.name}(${l.path})`).join(" → ")}`);
  }
  if (!inv.components.length) L.push("- none detected");
  L.push("");
  L.push("## Flags (guessed — confirm in the interview)");
  for (const [k, v] of Object.entries(inv.flags)) L.push(`- ${k}: ${JSON.stringify(v.value)}${v.evidence?.length ? ` — ${v.evidence.slice(0, 3).join("; ")}` : ""}`);
  L.push("");
  L.push(`## Maturity (0–4) — overall ${Math.round(inv.maturity.overall * 100)}%`);
  L.push(dims.map((d) => `${d} ${inv.maturity[d]}/4`).join(" · "));
  L.push("");
  L.push(`CI: ${inv.ci.providers.join(", ") || "none"}${inv.ci.securityScans.length ? ` · scans: ${inv.ci.securityScans.join(", ")}` : ""} · tests: ${inv.tests.frameworks.join(", ") || "none"} · lint: ${inv.quality.linters.join(", ") || "none"} · types: ${inv.quality.typecheck.join(", ") || "none"} · hooks: ${inv.quality.gitHooks.join(", ") || "none"}`);
  if (inv.infra.iac.length) L.push(`IaC: ${inv.infra.iac.map((i) => `${i.path} (${i.kinds.join(", ")})`).join(" · ")}`);
  if (inv.data.migrations.length) L.push(`Migrations: ${inv.data.migrations.join(", ")}`);
  if (inv.agents.length) L.push(`Agent configs: ${inv.agents.map((a) => `${a.agent} (${a.count})`).join(" · ")}`);
  if (inv.harness.installed) L.push(`Harness installed: ${inv.harness.version || "unknown version"}`);
  if (inv.recommendations.length) {
    L.push("");
    L.push("## Recommendations");
    for (const r of inv.recommendations) L.push(`- ${r}`);
  }
  return L.join("\n") + "\n";
}

const UI_ARCHETYPES = new Set(["web-frontend", "mobile-app", "desktop-app"]);

/**
 * Layers that match the folders as they are (brownfield: describe the code, do not redesign it).
 * Server shape: api → application → domain ← infrastructure. UI shape (FE-UI-04): features → kit → tokens.
 */
function suggestLayers(c, dirFiles, archetype) {
  const fl = dirFiles(c.path);
  const base = c.path === "." ? "" : c.path + "/";
  const roots = ["src/", "app/", "internal/", "lib/", ""];
  for (const r of roots) {
    const present = (names) => names.find((n) => fl.some((f) => f.startsWith(`${base}${r}${n}/`)));
    if (UI_ARCHETYPES.has(archetype)) {
      const kit = present(["components/ui", "ui-kit", "ui", "design-system", "components/kit", "kit"]);
      const features = present(["features", "modules", "widgets", "views", "screens"]) || (kit?.startsWith("components/") ? "components" : null);
      if (kit && features) {
        const tokens = present(["styles/tokens", "tokens", "theme/tokens"]);
        return [
          { name: "features", path: `${r}${features}`, mayImport: ["kit", ...(tokens ? ["tokens"] : [])] },
          { name: "kit", path: `${r}${kit}`, mayImport: tokens ? ["tokens"] : [] },
          ...(tokens ? [{ name: "tokens", path: `${r}${tokens}`, mayImport: [] }] : []),
        ];
      }
      continue;
    }
    const domain = present(["domain", "core", "model", "models", "entities"]);
    const app = present(["application", "usecases", "use-cases", "use_cases", "usecase", "services", "service", "features"]);
    const infra = present(["infrastructure", "infra", "adapters", "repositories", "repository", "repo", "persistence", "storage", "gateways", "db"]);
    const api = present(["api", "http", "routes", "controllers", "handlers", "web", "interfaces", "presentation", "transport", "rest", "grpc"]);
    const found = [domain, app, infra, api].filter(Boolean).length;
    if (found >= 3 && domain) {
      const L = [];
      // No application layer: handlers call the repositories directly today (transaction script).
      // Describe that; introducing use cases is an ADR, not a day-one violation.
      if (api) L.push({ name: "api", path: `${r}${api}`, mayImport: [app ? "application" : infra && "infrastructure", "domain"].filter(Boolean) });
      if (app) L.push({ name: "application", path: `${r}${app}`, mayImport: ["domain"] });
      if (infra) L.push({ name: "infrastructure", path: `${r}${infra}`, mayImport: [app && "application", "domain"].filter(Boolean) });
      L.push({ name: "domain", path: `${r}${domain}`, mayImport: [] });
      return L;
    }
  }
  return null;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
/**
 * Draft a plan (schemas/plan.schema.json) from an inventory. Every guessed value is listed in
 * `brief.answers` with origin "detected" so gate G1 shows what to confirm. Facts no scanner can
 * infer (tier, invariants, scope, compliance) are left at safe defaults and flagged.
 */
export function planDraft(inv) {
  const agentIds = new Set();
  for (const a of inv.agents || []) {
    const id = String(a.agent).toLowerCase().replace("windsurf", "devin");
    for (const known of ["claude", "codex", "cursor", "copilot", "gemini", "antigravity", "devin", "kiro", "cline", "opencode", "amp", "zed", "junie", "goose", "aider", "droid"]) if (id.includes(known)) agentIds.add(known);
  }
  if (!agentIds.size) for (const a of ["claude", "codex", "cursor", "copilot", "gemini"]) agentIds.add(a);
  const flags = Object.fromEntries(Object.entries(inv.flags || {}).map(([k, v]) => [k, v?.value ?? v]));
  const name = String(path.basename(inv.root || "project")).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  const answers = [];
  for (const c of inv.components || []) {
    answers.push({ id: `component:${c.name}`, question: `Archetype of ${c.path}`, answer: `${c.archetype} (${c.confidence}${c.alternatives?.length ? `; alternatives: ${c.alternatives.map((a) => a.archetype || a).join(", ")}` : ""})`, origin: "detected" });
  }
  for (const [k, v] of Object.entries(inv.flags || {})) {
    if (v && typeof v === "object" && "value" in v) answers.push({ id: `flag:${k}`, question: `Flag ${k}`, answer: `${JSON.stringify(v.value)}${v.evidence?.length ? ` — ${[].concat(v.evidence).slice(0, 3).join("; ")}` : ""}`, origin: "detected" });
  }
  answers.push({ id: "tier", question: "Rigor tier", answer: "commercial (default — confirm)", origin: "assumed" });
  answers.push({ id: "business_invariants", question: "Business invariants agents must never break", answer: "TODO — ask the user (references/interview.md block 0)", origin: "assumed" });
  return {
    $schema: "../schemas/plan.schema.json",
    mode: "brownfield",
    project: { name, summary: "", tier: "commercial", languages: { code: "en", docs: "en", conversation: "en" } },
    components: (inv.components || []).map((c) => ({
      name: c.name,
      path: c.path,
      archetype: c.archetype,
      stack: c.stack || [],
      packageNames: c.packageNames || [],
      dependsOn: c.dependsOn || [],
      commands: c.commands || {},
      ...(c.suggestedLayers?.length ? { layers: c.suggestedLayers } : {}),
    })),
    flags,
    agents: { enabled: [...agentIds] },
    ci: { provider: inv.ci?.providers?.includes("gitlab") && !inv.ci?.providers?.includes("github-actions") ? "gitlab" : inv.ci?.providers?.includes("github-actions") ? "github" : "auto" },
    rules: { include: [], exclude: [], custom: [] },
    brief: { answers },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const { flags } = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h) {
    process.stdout.write("usage: node scripts/detect.mjs [--root <dir>] [--format json|text|plan] [--out <file>]\n  --format plan   draft plan.json for scaffold (review it with the user at gate G1)\n");
  } else {
    const root = flags.root || process.cwd();
    if (!isDir(root)) {
      process.stderr.write(`detect: ${root} is not a directory\n`);
      process.exitCode = 2;
    } else {
      const inv = detect(root);
      const text = flags.format === "text" ? renderText(inv) : flags.format === "plan" ? JSON.stringify(planDraft(inv), null, 2) + "\n" : JSON.stringify(inv, null, 2) + "\n";
      if (flags.out) {
        writeFileSafe(path.resolve(flags.out), text);
        process.stdout.write(`detect: wrote ${flags.out}\n`);
      } else process.stdout.write(text);
    }
  }
}
