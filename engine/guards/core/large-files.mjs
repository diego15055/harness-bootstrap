export default {
  id: "large-files",
  title: "File too large for agents and reviewers",
  rules: ["CODE-03"],
  severity: "warning",
  include: ["**/*.{ts,tsx,js,jsx,mjs,cjs,py,go,java,kt,rb,php,rs,cs,swift,dart,scala,vue,svelte,c,cc,cpp,h,hpp}"],
  exclude: ["**/*.generated.*", "**/*.gen.*", "**/*_pb2.py", "**/*.pb.go", "**/generated/**", "**/__generated__/**", "**/migrations/**", "**/*.d.ts", "**/vendor/**"],
  options: { maxLines: 600 },
  fix: "Split by responsibility (one concept per file). Large files cost agents context and hide defects in review.",
  scan({ lines, options }) {
    const max = options.maxLines || 600;
    const n = lines.length;
    return n > max ? [{ line: max + 1, message: `${n} lines (limit ${max})` }] : [];
  },
};
