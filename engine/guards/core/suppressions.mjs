import { stripComments, findAll, lineIndex, lineAt, blankStrings, looksMinified } from "../../lib/scan.mjs";

// Lint, type-check, security-scanner and coverage suppressions must name what they silence and say why
// (CORE-04). A reason counts when it is on the same line, in the tool's own syntax or a trailing comment,
// or in the comment line(s) directly above. A "blanket" suppression silences every rule: it is reported
// even with a reason, as a warning, so it gets narrowed.

const JS = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i;
const CSS = /\.(?:css|scss|sass|less|vue|svelte|astro)$/i;
const PY = /\.pyi?$/i;
const GO = /\.go$/i;
const RB = /\.(?:rb|rake)$|(?:^|\/)(?:Gemfile|Rakefile)$/;
const PHP = /\.php$/i;
const DOCKER = /(?:^|\/)(?:Dockerfile|Containerfile)(?:\.[\w.-]+)?$|\.dockerfile$/i;
const SH = /\.(?:sh|bash|zsh)$/i;
const SWIFT = /\.swift$/i;
const IAC = /\.(?:tf|tfvars|hcl|ya?ml)$|(?:^|\/)(?:Dockerfile|Containerfile)(?:\.[\w.-]+)?$/i;
const JVM = /\.(?:java|kt|kts|scala|groovy)$/i;
const CS = /\.cs$/i;
const RS = /\.rs$/i;
const CC = /\.(?:c|h|cc|cpp|cxx|hpp|hh|hxx|m|mm)$/i;
const DART = /\.dart$/i;
const SQL = /\.sql$/i;
const or = (...res) => ({ test: (f) => res.some((r) => r.test(f)) });

const LIST = (id) => String.raw`(${id}(?:\s*,\s*${id})*)`;
const all = (r) => !r || /(?:^|[\s,"'])(?:all|ALL)(?:$|[\s,"'])/.test(r);

/**
 * tool: label · files: which files · re: the directive (matched on raw text) · where: comment | code
 * style: dashdash (rules, then ` -- reason`) | tail (rules matched by `rules`, the rest is the reason) | args (`(…)` arguments)
 * blanket(rules, match): silences every rule · kind: lint | type | security | coverage · fix: the correct form
 */
const DIRECTIVES = [
  { tool: "ESLint", files: JS, re: /\b(?:eslint|oxlint)-disable(?:-next-line|-line)?(?![\w-])/, style: "dashdash", kind: "lint",
    fix: "`// eslint-disable-next-line <rule> -- <why>`" },
  { tool: "Stylelint", files: CSS, re: /\bstylelint-disable(?:-next-line|-line)?(?![\w-])/, style: "dashdash", kind: "lint",
    fix: "`/* stylelint-disable-next-line <rule> -- <why> */`" },
  { tool: "Biome", files: or(JS, CSS), re: /\bbiome-ignore(?:-all|-start)?(?![\w-])/, style: "tail", rules: /^\s+([\w/]+)/, kind: "lint",
    blanket: (r) => !r || /^(?:lint|format|assist)$/.test(r), fix: "`// biome-ignore lint/<group>/<rule>: <why>`" },
  { tool: "Deno lint", files: JS, re: /\bdeno-lint-ignore(?:-file)?(?![\w-])/, style: "dashdash", kind: "lint" },
  { tool: "TypeScript", files: JS, re: /@ts-(?:ignore|expect-error|nocheck)\b/, style: "tail", kind: "type",
    blanket: (r, m) => m === "@ts-nocheck", fix: "`// @ts-expect-error -- <why the types are wrong>` (it fails once the error is gone); better, fix the type" },
  { tool: "mypy/pyright", files: PY, re: /\b(?:type|pyright):\s*ignore\b/, style: "tail", rules: /^\[([^\]]*)\]/, kind: "type",
    fix: "`# type: ignore[<code>]  # <why>`" },
  { tool: "mypy", files: PY, re: /#\s*mypy:\s*ignore-errors\b/, style: "tail", kind: "type", blanket: () => true },
  { tool: "noqa", files: or(PY, SQL), re: /(?:#|--)\s*(?:(?:ruff|flake8)\s*:\s*)?noqa\b/i, style: "tail", kind: "lint",
    rules: new RegExp(String.raw`^\s*:\s*` + LIST(String.raw`[A-Z]+\d+`), "i"), fix: "`# noqa: <CODE>  # <why>`" },
  { tool: "pylint", files: PY, re: /#\s*pylint:\s*disable(?:-next)?\s*=/, style: "tail", rules: new RegExp("^\\s*" + LIST(String.raw`[\w-]+`)), kind: "lint",
    blanket: all, fix: "`# pylint: disable=<message>  # <why>`" },
  { tool: "nosec", files: or(PY, GO), re: /#\s*nosec\b/i, style: "tail", rules: /^\s*:?\s*([BG]\d{3}(?:[\s,]+[BG]\d{3})*)/, kind: "security",
    fix: "`# nosec B602  # <why it is safe>` (Go: `// #nosec G204 -- <why it is safe>`)" },
  { tool: "golangci-lint", files: GO, re: /\/\/\s?nolint\b/, style: "tail", rules: /^:([\w,-]+)/, kind: "lint", blanket: all,
    fix: "`//nolint:<linter> // <why>`" },
  { tool: "RuboCop", files: RB, re: /#\s*rubocop\s*:\s*(?:disable|todo)\b/, style: "tail", rules: new RegExp("^\\s+" + LIST(String.raw`[\w/]+`)), kind: "lint",
    blanket: all },
  { tool: "PHP_CodeSniffer", files: PHP, re: /\bphpcs:(?:ignore|disable)\b/, style: "dashdash", kind: "lint",
    fix: "`// phpcs:ignore <Standard.Category.Sniff> -- <why>`" },
  { tool: "PHPStan", files: PHP, re: /@phpstan-ignore(?:-line|-next-line)?(?![\w-])/, style: "tail", rules: new RegExp("^\\s+" + LIST(String.raw`[\w.]+`)), kind: "type",
    blanket: (r, m) => m !== "@phpstan-ignore" || !r, fix: "`// @phpstan-ignore <identifier> (<why>)`" },
  { tool: "Psalm", files: PHP, re: /@psalm-suppress\b/, style: "tail", rules: /^\s+(\w+)/, kind: "type", blanket: all },
  { tool: "ShellCheck", files: or(SH, DOCKER), re: /#\s*shellcheck\s+disable\s*=/, style: "tail", kind: "lint", blanket: all,
    rules: new RegExp("^\\s*" + LIST(String.raw`(?:SC\d+(?:-SC\d+)?|all)`), "i"), fix: "`# shellcheck disable=SC2086 # <why>`" },
  { tool: "hadolint", files: DOCKER, re: /#\s*hadolint\s+ignore\s*=/, style: "tail", rules: new RegExp("^\\s*" + LIST(String.raw`(?:DL|SC)\d+`)), kind: "lint" },
  { tool: "SwiftLint", files: SWIFT, re: /\bswiftlint:disable(?::next|:this|:previous)?\b/, style: "dashdash", sep: /\s+(?:--+|-|\/\/)\s+/, kind: "lint", blanket: all },
  { tool: "Semgrep", files: null, re: /\bnosemgrep\b/, style: "tail", rules: new RegExp(String.raw`^\s*:\s*` + LIST(String.raw`[\w.-]+`)), kind: "security" },
  { tool: "Checkov", files: IAC, re: /\bcheckov:skip=/, style: "tail", rules: /^(\w+)/, kind: "security", blanket: () => false,
    fix: "`#checkov:skip=<CKV_ID>:<why it is safe>`" },
  { tool: "tfsec/Trivy", files: IAC, re: /\b(?:tfsec|trivy):ignore:/, style: "tail", rules: /^([\w-]+)/, kind: "security", blanket: () => false },
  { tool: "TFLint", files: IAC, re: /\btflint-ignore\s*:/, style: "tail", rules: new RegExp("^\\s*" + LIST(String.raw`[\w-]+`)), kind: "lint", blanket: all },
  { tool: "KICS", files: IAC, re: /\bkics-scan\s+ignore(?:-line|-block)?\b/, style: "tail", kind: "security", blanket: () => true },
  { tool: "clang-tidy", files: CC, re: /\bNOLINT(?:NEXTLINE|BEGIN)?\b/, style: "tail", rules: /^\(([^)]*)\)/, kind: "lint", fix: "`// NOLINT(<check>): <why>`" },
  { tool: "cppcheck", files: CC, re: /\bcppcheck-suppress(?:-file|-begin)?\b/, style: "tail", rules: /^\s+([\w-]+)/, kind: "lint" },
  { tool: "PMD", files: JVM, re: /\bNOPMD\b/, style: "tail", kind: "lint", blanket: () => true, fix: "`@SuppressWarnings(\"PMD.<Rule>\") // <why>`" },
  { tool: "SonarQube", files: null, re: /\bNOSONAR\b/, style: "tail", kind: "lint", blanket: () => true },
  // code-level suppressions
  { tool: "@SuppressWarnings", files: or(JVM, CS), re: /@(?:file:)?Suppress(?:Warnings|FBWarnings)?\s*\(|\[\s*(?:assembly:\s*|module:\s*)?SuppressMessage(?:Attribute)?\s*\(/,
    where: "code", style: "args", kind: "lint", blanket: (r) => /["']all["']/i.test(r),
    fix: "`@SuppressWarnings(\"unchecked\") // <why>`; SpotBugs and C# `SuppressMessage` take `justification = \"<why>\"`" },
  { tool: "Rust lint attribute", files: RS, re: /#!?\[\s*(?:allow|expect)\s*\(/, where: "code", style: "args", kind: "lint",
    blanket: (r) => /\b(?:warnings|clippy::all)\b/.test(r), fix: "`#[allow(<lint>, reason = \"<why>\")]` (Rust ≥ 1.81; enforce with clippy's `allow_attributes_without_reason`)" },
  { tool: "#pragma warning", files: CS, re: /#pragma\s+warning\s+disable\b/, where: "code", style: "tail", rules: new RegExp("^\\s*" + LIST(String.raw`\w+`)), kind: "lint",
    fix: "`#pragma warning disable CA1234 // <why>`, restored right after" },
  { tool: "compiler pragma", files: CC, re: /#pragma\s+(?:GCC|clang)\s+diagnostic\s+ignored\b|#pragma\s+warning\s*\(\s*disable\b/, where: "code", style: "tail", kind: "lint", blanket: () => false },
  // coverage exclusions (warnings): they hide untested code from the coverage gate
  { tool: "coverage", files: JS, re: /\b(?:istanbul|c8|v8)\s+ignore\s+(?:next|if|else|file|start)\b/, style: "tail", rules: /^\s*(\d+)/, kind: "coverage" },
  { tool: "coverage", files: PY, re: /#\s*pragma:\s*no\s+(?:cover|branch)\b/, style: "tail", kind: "coverage" },
  { tool: "coverage", files: DART, re: /\/\/\s*coverage:ignore-(?:line|start|file)\b/, style: "tail", kind: "coverage" },
];

// Lines whose coverage exclusion is a well-known idiom, not hidden logic.
const COVERAGE_IDIOM = /^\s*(?:if\s+__name__\s*==|if\s+(?:typing\.)?TYPE_CHECKING\b|@(?:typing\.)?overload\b|@(?:abc\.)?abstract\w*\b|raise\s+NotImplementedError\b|def\s+__repr__\b|\.\.\.\s*$|pass\s*$)/;
// Text that is another directive, not an explanation.
const DIRECTIVE_WORD = /^(?:eslint|oxlint|stylelint|biome-ignore|deno-lint|@ts-|type:\s*ignore|pyright:|mypy:|noqa|ruff:|flake8:|pylint:|#?\s*nosec|nolint|rubocop:|phpcs:|@phpstan|@psalm|shellcheck|hadolint|swiftlint:|nosemgrep|checkov:|tfsec:|trivy:|tflint-ignore|kics-scan|NOLINT|cppcheck-|NOPMD|NOSONAR|istanbul|c8\s|v8\s|pragma:|coverage:|harness-ignore|fmt:|isort:|prettier-ignore|@Suppress|#!?\[)/i;
const PLACEHOLDER = /^(?:<[^>]*>|\.+|todo|fixme|tbd|wip|temp|tmp|hack|xxx|fix|later|ignore[ds]?|disabled?|reason|why|explanation|n\/a|na|none)$/i;
const TICKET = /#\d+|\b[A-Z][A-Z0-9]+-\d+\b|https?:\/\/\S+/;
const GENERATED = /@generated|DO NOT EDIT|auto-?generated|generated by|this file (?:is|was) generated/i;
const COMMENT_PREFIX_OK = /(?:^|\/\/|\/\*|#|--|\*|<!--|;)[\s*!]*@?$/;

const INCLUDE_EXT = "js,jsx,ts,tsx,mjs,cjs,mts,cts,vue,svelte,astro,css,scss,sass,less,py,pyi,go,rb,rake,php,sh,bash,zsh,swift,tf,tfvars,hcl,yml,yaml,java,kt,kts,scala,groovy,cs,rs,c,h,cc,cpp,cxx,hpp,hh,hxx,m,mm,dart,sql";

export default {
  id: "suppressions",
  title: "Check suppressed without a reason",
  rules: ["CORE-04", "CODE-01"],
  severity: "error",
  include: [`**/*.{${INCLUDE_EXT}}`, "**/Dockerfile", "**/Dockerfile.*", "**/Containerfile", "**/*.dockerfile", "**/Gemfile", "**/Rakefile"],
  options: { coverage: true, requireTicket: false },
  fix: "Fix the cause instead of silencing the check. If the suppression must stay, scope it to the specific rule(s) and say why on the same line (the tool's own syntax, e.g. `-- why` for ESLint, `reason = \"…\"` for Rust, `justification = \"…\"` for SpotBugs/C#) or in a comment directly above.",
  scan({ file, content, lang, options }) {
    if (lang === "none" || looksMinified(content) || GENERATED.test(content.split(/\r?\n/, 8).join("\n"))) return [];
    const directives = DIRECTIVES.filter((d) => (!d.files || d.files.test(file)) && (d.kind !== "coverage" || options.coverage !== false));
    if (!directives.length) return [];
    const stripped = stripComments(content, lang);
    const raw = content.split("\n");
    const code = stripped.split("\n");
    const starts = lineIndex(content);
    const out = [];
    const seen = new Set();
    for (const d of directives) {
      for (const m of findAll(content, d.re)) {
        const ln = lineAt(starts, m.index);
        const col = m.index - starts[ln - 1];
        const rawLine = raw[ln - 1].replace(/\r$/, "");
        const codeLine = code[ln - 1].replace(/\r$/, "");
        const cStart = commentStart(rawLine, codeLine);
        if ((d.where || "comment") === "comment") {
          if (cStart < 0 || col < cStart) continue;
          if (!/^(?:#|\/\/|--)/.test(m.match) && !COMMENT_PREFIX_OK.test(rawLine.slice(cStart, col))) continue; // prose that mentions a directive
        } else {
          if (cStart >= 0 && col >= cStart) continue;
          if (blankStrings(codeLine)[col] !== rawLine[col]) continue; // inside a string literal
        }
        const key = `${ln}:${d.tool}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const end = col + m.match.length;
        const { rules, reason: inline } = parse(d, d.where === "code" ? codeLine.slice(end) : rawLine.slice(end));
        if (d.kind === "coverage" && PY.test(file) && COVERAGE_IDIOM.test(codeLine)) continue;
        const sameLine = d.where === "code" && cStart >= 0 ? cleanReason(stripCommentMarkers(rawLine.slice(cStart))) : "";
        const reason = [inline, sameLine, reasonAbove(raw, code, ln - 1)].find(meaningful) || "";
        const blanket = d.blanket ? d.blanket(rules, m.match.trim()) : !rules;
        const fix = d.fix ? `Fix the cause first. If the suppression must stay, scope it and say why: ${d.fix}.` : undefined;
        const f = finding(d, { reason, blanket, options });
        if (f) out.push({ line: ln, ...f, ...(fix ? { fix } : {}) });
      }
    }
    return out.sort((a, b) => a.line - b.line);
  },
};

function finding(d, { reason, blanket, options }) {
  if (d.kind === "coverage") return reason ? null : { message: `${d.tool} exclusion without a reason (hides untested code from the coverage gate)`, severity: "warning" };
  if (!reason) {
    return blanket
      ? { message: `blanket ${d.tool} suppression without a reason (it silences every check)`, severity: "error" }
      : { message: `${d.tool} suppression without a reason`, severity: "error" };
  }
  if (options.requireTicket && !TICKET.test(reason)) return { message: `${d.tool} suppression reason has no tracked item (#123, ABC-123 or a URL)`, severity: "error" };
  if (blanket) return { message: `blanket ${d.tool} suppression silences every check: name the specific rule(s)`, severity: "warning" };
  return null;
}

function parse(d, tail) {
  const t = tail.replace(/\s*(?:\*\/|-->|#\}).*$/, "");
  if (d.style === "dashdash") {
    const [rules, ...rest] = t.split(d.sep || /\s+--+(?:\s|$)/);
    return { rules: rules.trim(), reason: cleanReason(rest.join(" ")) };
  }
  if (d.style === "args") {
    let depth = 1;
    let i = 0;
    for (; i < t.length && depth > 0; i++) {
      if (t[i] === "(") depth++;
      else if (t[i] === ")") depth--;
    }
    const args = depth === 0 ? t.slice(0, i - 1) : t; // arguments may continue on the next line
    const named = /\b(?:reason|justification)\s*=\s*(?:@?"([^"]*)"|'([^']*)')/i.exec(args);
    return { rules: args.replace(/\b(?:reason|justification)\s*=.*$/i, "").trim(), reason: cleanReason(named ? named[1] ?? named[2] : "") };
  }
  const m = d.rules ? d.rules.exec(t) : null;
  return { rules: m ? (m[1] || "").trim() : "", reason: cleanReason(m ? t.slice(m.index + m[0].length) : t) };
}

/** Column where the comment starts on this line (first character blanked by stripComments), or -1. */
function commentStart(rawLine, codeLine) {
  for (let i = 0; i < rawLine.length; i++) if (rawLine[i] !== (codeLine[i] ?? "")) return i;
  return -1;
}

function stripCommentMarkers(s) {
  return s.replace(/^\s*(?:\/\/+|#+|\/\*+|\*+|--|<!--|;+)\s?/, "").replace(/\s*(?:\*\/|-->)\s*$/, "");
}

function cleanReason(text) {
  const t = String(text || "")
    .replace(/\s*(?:\*\/|-->).*$/, "")
    .replace(/^[\s:;,.\-–—#/*(]+/, "")
    .replace(/[\s)*/]+$/, "")
    .trim();
  return !t || DIRECTIVE_WORD.test(t) ? "" : t;
}

function meaningful(r) {
  return Boolean(r) && r.length >= 3 && /\p{L}/u.test(r) && !PLACEHOLDER.test(r);
}

/** Explanation in the contiguous comment-only lines directly above (up to 3). */
function reasonAbove(raw, code, idx) {
  const parts = [];
  for (let k = idx - 1; k >= 0 && k >= idx - 3; k--) {
    const r = raw[k].replace(/\r$/, "");
    if (!r.trim() || code[k].trim()) break;
    const text = cleanReason(stripCommentMarkers(r));
    if (!text && DIRECTIVE_WORD.test(stripCommentMarkers(r).trim())) break;
    if (text) parts.unshift(text);
  }
  return parts.join(" ");
}
