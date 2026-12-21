import { stripComments, findAll, isTestFile, sourceLang, blankStrings, looksMinified } from "../../lib/scan.mjs";

// [regex, message, severity, kind]. kind "print": an ad-hoc stdout/stderr print. Prints are warnings, are
// controlled by `options.prints` (legacy alias `options.consoleLog`), and are allowed in CLI components and in
// program entry points (the file that declares main). Breakpoints and dumps are always reported.
const PRINT = "print";
// Not a call when the name is being declared (`def print(`, `func println(`…).
const CALL = String.raw`(?<![\w.])(?<!(?:def|func|fun|fn|void)\s+)`;
const call = (names) => new RegExp(CALL + names + String.raw`\s*\(`);
const PATTERNS = {
  javascript: [
    [/(?<![\w.$])debugger\s*;?/, "debugger statement", "error"],
    [/\bconsole\.(?:log|debug|trace|dir|table)\s*\(/, "console.log left in code", "warning", PRINT],
  ],
  python: [
    [/\b(?:pdb|ipdb|pudb)\.set_trace\s*\(|(?<![\w.])breakpoint\s*\(\s*\)|\bimport\s+(?:i?pdb|pudb)\b/, "debugger breakpoint", "error"],
    [call("p?print"), "print() left in code", "warning", PRINT],
    [/\bpprint\.pprint\s*\(/, "pprint() left in code", "warning", PRINT],
  ],
  ruby: [[/\bbinding\.(?:pry|irb)\b|\bbyebug\b|(?<![\w.:])debugger\b/, "debugger breakpoint", "error"]],
  php: [[/\b(?:var_dump|dd|dump|print_r)\s*\(/, "debug dump", "error"]],
  go: [
    [/\b(?:spew\.(?:Dump|Printf?)|litter\.Dump|pp\.(?:Println|Print))\s*\(/, "debug dump", "error"],
    [/\bfmt\.Print(?:ln|f)?\s*\(/, "fmt.Println left in code", "warning", PRINT],
    [call("print(?:ln)?"), "builtin println left in code", "warning", PRINT],
  ],
  java: [
    [/\bSystem\.(?:out|err)\.print(?:ln|f)?\s*\(/, "System.out.println left in code", "warning", PRINT],
    [/\.printStackTrace\s*\(\s*\)/, "printStackTrace() instead of the logger", "warning", PRINT],
  ],
  kotlin: [
    [call("print(?:ln)?"), "println() left in code", "warning", PRINT],
    [/\.printStackTrace\s*\(\s*\)/, "printStackTrace() instead of the logger", "warning", PRINT],
  ],
  rust: [
    [/(?<![\w:])dbg!\s*\(/, "dbg! left in code", "error"],
    [/(?<![\w:])e?print(?:ln)?!\s*\(/, "println! left in code", "warning", PRINT],
  ],
  csharp: [
    [/\bDebugger\.(?:Break|Launch)\s*\(/, "debugger breakpoint", "error"],
    [/\bConsole\.(?:Write(?:Line)?)\s*\(/, "Console.WriteLine left in code", "warning", PRINT],
  ],
  swift: [[call("(?:print|debugPrint|dump)"), "print() left in code", "warning", PRINT]],
  dart: [[call("print"), "print() left in code", "warning", PRINT]],
  elixir: [[/\bIO\.inspect\b|\bIEx\.pry\b|\bdbg\s*\(/, "debug inspect left in code", "warning", PRINT]],
};

// A file that declares the program's entry point may print: that is its interface, not a leftover.
const ENTRY = {
  python: /^if\s+__name__\s*==\s*["']__main__["']\s*:/m,
  go: /^package\s+main\b/m,
  rust: /^\s*(?:pub\s+)?(?:async\s+)?fn\s+main\s*\(/m,
  java: /\bstatic\s+void\s+main\s*\(/,
  kotlin: /^\s*(?:suspend\s+)?fun\s+main\s*\(/m,
  csharp: /\bstatic\s+(?:async\s+)?(?:void|int|Task(?:<int>)?)\s+Main\s*\(/,
  dart: /^\s*(?:Future<void>|void)\s+main\s*\(/m,
};
// Unit tests that live inside a source file (Rust `#[cfg(test)] mod tests`, conventionally at the end).
const INLINE_TESTS = { rust: /^\s*#\[cfg\(test\)\]/m };
const ENTRY_FILES = /(?:^|\/)(?:__main__\.py|main\.swift|Program\.cs|manage\.py|setup\.py|noxfile\.py|fabfile\.py|conftest\.py)$/;
const EXT_LANG = { ex: "elixir" };

export default {
  id: "debug-artifacts",
  title: "Debug leftovers",
  rules: ["CODE-05", "MOB-02"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,vue,svelte,astro,py,rb,php,go,java,kt,rs,cs,swift,dart,ex}"],
  exclude: ["**/scripts/**", "**/bin/**", "**/cli/**", "**/examples/**", "**/.github/**", "**/*.config.*"],
  options: { prints: true },
  fix: "Remove the breakpoint, dump or print. Diagnostics that must stay go through the project's structured logger at the right level (debug/info), never stdout. CLI output belongs in a CLI component or the entry-point file.",
  scan({ file, content, lang, options, component }) {
    if (isTestFile(file) || looksMinified(content)) return [];
    const ext = file.split(".").pop().toLowerCase();
    let sl = EXT_LANG[ext] || sourceLang(file);
    if (sl === "typescript") sl = "javascript";
    const list = PATTERNS[sl];
    if (!list) return [];
    const printsOn = options.prints !== false && options.consoleLog !== false && component?.archetype !== "cli";
    const code = codeOnly(content, lang, sl);
    const entry = ENTRY_FILES.test(file) ? 1 : entryLine(content, sl);
    const tests = INLINE_TESTS[sl] ? findAll(content, INLINE_TESTS[sl])[0]?.line || 0 : 0;
    const out = [];
    const seen = new Set();
    for (const [re, msg, sev, kind] of list) {
      if (kind === PRINT && !printsOn) continue;
      for (const m of findAll(code, re)) {
        if (seen.has(m.line) || (tests && m.line >= tests)) continue;
        if (kind === PRINT && entry && m.line >= entry) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg, severity: sev });
      }
    }
    return out;
  },
};

/** First line from which prints are allowed (entry-point files), or 0. */
function entryLine(content, sl) {
  const re = ENTRY[sl];
  if (!re) return 0;
  const m = findAll(content, re)[0];
  if (!m) return 0;
  // Python: only the `if __name__ == "__main__":` block (to end of file); other languages: the whole file.
  return sl === "python" ? m.line : 1;
}

/** Comments removed and string contents blanked, so examples in docstrings and messages never match. */
function codeOnly(content, lang, sl) {
  let src = stripComments(content, lang);
  if (sl === "python") src = src.replace(/("""|''')[\s\S]*?\1/g, (s) => s.replace(/[^\n]/g, " "));
  // Rust lifetimes ('a) are not quotes: blank only double-quoted strings there.
  if (sl === "rust") return src.replace(/"(?:[^"\\\n]|\\.)*"/g, (s) => " ".repeat(s.length));
  return src.split("\n").map((l) => blankStrings(l)).join("\n");
}
