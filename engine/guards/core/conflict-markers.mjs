import { matchLines } from "../../lib/scan.mjs";

export default {
  id: "conflict-markers",
  title: "Unresolved merge conflict",
  rules: [],
  severity: "error",
  include: ["**/*"],
  exclude: ["**/*.{png,jpg,jpeg,gif,webp,ico,pdf,zip,gz,woff,woff2}"],
  fix: "Resolve the conflict: keep the intended side, delete the <<<<<<< ======= >>>>>>> markers, and re-run tests.",
  scan({ content }) {
    return matchLines(content, /^(?:<{7} |>{7} |\|{7} )/m, "merge conflict marker");
  },
};
