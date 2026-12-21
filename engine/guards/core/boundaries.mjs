import { extractImports, resolveImport, targetComponent } from "../../lib/imports.mjs";

export default {
  id: "boundaries",
  title: "Cross-component import not declared in dependsOn",
  rules: ["ARCH-01", "ARCH-04"],
  severity: "error",
  include: ["**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,vue,svelte,py,go,java,kt,cs,rs,php,rb}"],
  fix: "Talk to the other component through its published contract (HTTP/RPC/events or its public package API). If the dependency is intended, a human adds it to components[].dependsOn in harness/config.json (and an ADR if it changes the architecture).",
  scan({ file, content, component, ctx }) {
    const comps = ctx.config.components || [];
    if (!component || comps.length < 2) return [];
    const allowed = new Set(component.dependsOn || []);
    const out = [];
    for (const imp of extractImports(file, content)) {
      const target = targetComponent(resolveImport(file, imp, ctx), ctx);
      if (!target || target.name === component.name || allowed.has(target.name)) continue;
      out.push({ line: imp.line, message: `${component.name} imports ${target.name} ("${imp.spec}") but dependsOn does not allow it` });
    }
    return out;
  },
};
