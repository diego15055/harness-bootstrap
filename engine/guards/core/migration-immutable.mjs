import { matchAny } from "../../lib/glob.mjs";
import { BUILTIN_ALIASES } from "../../lib/config.mjs";

export default {
  id: "migration-immutable",
  title: "Applied migration modified",
  rules: ["DB-MIG-02"],
  severity: "error",
  fix: "Never edit or delete a migration that may have run anywhere. Revert the change and add a new forward migration.",
  scanProject({ base, config, diffNameStatus }) {
    if (!base) return [];
    const globs = config.aliases?.["@migrations"] || BUILTIN_ALIASES["@migrations"];
    const changes = diffNameStatus(base) || [];
    return changes
      .filter((c) => (c.status === "M" || c.status === "D" || c.status === "R") && matchAny(c.from || c.file, globs))
      .filter((c) => !/(^|\/)(README|readme)[^/]*$|\.md$/.test(c.file))
      .map((c) => ({ file: c.from || c.file, line: 0, message: `${{ M: "modified", D: "deleted", R: "renamed" }[c.status]} migration ${c.from || c.file} (relative to ${base})` }));
  },
};
