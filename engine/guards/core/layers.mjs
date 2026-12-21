import { normalizePath } from "../../lib/glob.mjs";
import { extractImports, resolveImport, pathWithinComponent } from "../../lib/imports.mjs";

function layerOf(relPath, component) {
  const base = normalizePath(component.path || ".").replace(/\/+$/, "");
  const prefix = base === "" || base === "." ? "" : base + "/";
  let best = null;
  for (const layer of component.layers || []) {
    const lp = prefix + normalizePath(layer.path).replace(/\/+$/, "");
    if (relPath === lp || relPath.startsWith(lp + "/")) {
      if (!best || lp.length > best.len) best = { layer, len: lp.length };
    }
  }
  return best?.layer || null;
}

export default {
  id: "layers",
  title: "Layer dependency points the wrong way",
  rules: ["ARCH-02", "FE-UI-04"],
  severity: "error",
  include: ["**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,vue,svelte,py,go,java,kt,cs,rs,php,rb}"],
  fix: "Invert the dependency: depend on an abstraction (port/interface) owned by the inner layer, or move the code to the layer that is allowed to know about it. The allowed direction is components[].layers[].mayImport in harness/config.json (see the architecture ADR).",
  scan({ file, content, component, ctx }) {
    if (!component?.layers?.length) return [];
    const own = layerOf(file, component);
    if (!own) return [];
    const may = new Set(own.mayImport || []);
    const out = [];
    for (const imp of extractImports(file, content)) {
      const resolved = resolveImport(file, imp, ctx);
      const p = pathWithinComponent(resolved, component);
      if (!p) continue;
      const target = layerOf(p, component);
      if (!target || target.name === own.name || may.has(target.name)) continue;
      out.push({ line: imp.line, message: `layer "${own.name}" imports layer "${target.name}" ("${imp.spec}"); allowed: ${[...may].join(", ") || "none"}` });
    }
    return out;
  },
};
