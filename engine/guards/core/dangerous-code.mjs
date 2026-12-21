import { stripComments, findAll, isTestFile, sourceLang } from "../../lib/scan.mjs";

const RULES = {
  javascript: [
    [/(?<![.\w$])eval\s*\(/, "eval() executes arbitrary code"],
    [/\bnew\s+Function\s*\(/, "new Function() executes arbitrary code"],
    [/\bset(?:Timeout|Interval)\s*\(\s*["'`]/, "string passed to setTimeout/setInterval is evaluated"],
    [/\b(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|[^,)]*\+)/, "shell command built from strings (command injection)"],
    [/\bspawn(?:Sync)?\s*\([^)]*shell\s*:\s*true/, "spawn with shell: true"],
    [/\bvm\.(?:runIn(?:New|This)?Context|compileFunction)\s*\(/, "vm module is not a security sandbox"],
    [/\bunserialize\s*\(|\bnode-serialize\b/, "unsafe deserialization"],
  ],
  python: [
    [/(?<![.\w])(?:eval|exec)\s*\(/, "eval()/exec() executes arbitrary code"],
    [/\bpickle\.loads?\s*\(|\bcPickle\.loads?\s*\(|\bdill\.loads?\s*\(|\bmarshal\.loads?\s*\(/, "unsafe deserialization (pickle/marshal)"],
    [/\byaml\.load\s*\((?![^)]*Loader\s*=\s*(?:yaml\.)?(?:Safe|CSafe)Loader)/, "yaml.load without SafeLoader"],
    [/\bsubprocess\.\w+\([^)]*shell\s*=\s*True/, "subprocess with shell=True"],
    [/\bos\.(?:system|popen)\s*\(/, "os.system/os.popen run through the shell"],
    [/\b__import__\s*\(\s*(?!["'])/, "dynamic import of a computed module name"],
  ],
  go: [[/exec\.Command\(\s*"(?:sh|bash|cmd)"\s*,\s*"(?:-c|\/c)"\s*,[^)]*(?:\+|Sprintf)/, "shell command built from strings"]],
  java: [
    [/\bnew\s+ObjectInputStream\s*\(/, "Java native deserialization"],
    [/Runtime\.getRuntime\(\)\.exec\s*\([^)]*\+/, "shell command built from strings"],
    [/\bScriptEngineManager\b/, "script engine evaluates code"],
  ],
  kotlin: [[/\bObjectInputStream\s*\(/, "native deserialization"]],
  csharp: [[/\bBinaryFormatter\b|\bNetDataContractSerializer\b|\bLosFormatter\b/, "insecure .NET deserializer"]],
  ruby: [[/(?<![.\w])eval\s*\(|\bMarshal\.load\b|\bYAML\.load\s*\((?![^)]*permitted)/, "eval / unsafe deserialization"]],
  php: [[/\b(?:eval|assert)\s*\(\s*\$|\bunserialize\s*\(\s*\$|\b(?:shell_exec|system|passthru|exec)\s*\(\s*\$/, "code/command execution from variables"]],
};

export default {
  id: "dangerous-code",
  title: "Dynamic code execution or unsafe deserialization",
  rules: ["SEC-INPUT-02", "SEC-INPUT-03", "ML-07", "EMB-01", "AI-LLM-02", "AI-LLM-11"],
  severity: "error",
  include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,py,go,java,kt,cs,rb,php}"],
  exclude: ["**/*.config.{js,mjs,cjs,ts}"],
  fix: "Use a parser, an allowlist/lookup table or a safe API (execFile/spawn with an argument array, json/yaml.safe_load, schema-validated DTOs). Never evaluate or deserialize untrusted input.",
  scan({ file, content, lang }) {
    if (isTestFile(file)) return [];
    const sl = sourceLang(file);
    const rules = RULES[sl === "typescript" ? "javascript" : sl] || [];
    const clean = stripComments(content, lang);
    const out = [];
    const seen = new Set();
    for (const [re, msg] of rules) {
      for (const m of findAll(clean, re)) {
        if (seen.has(m.line)) continue;
        seen.add(m.line);
        out.push({ line: m.line, message: msg });
      }
    }
    return out;
  },
};
