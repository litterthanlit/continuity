import { isAbsolute, relative, sep } from "node:path";
import { BUILD_DIR, CONFIG_FILE, INVALID_WORK_DIR, OUT_DIR, PROJECTS_DIR, WORK_CONFIG, WORK_ROOT, rel } from "../../paths.js";
import { UsageError } from "./args.js";

/** Only native separators become slashes. A backslash in a POSIX filename is literal. */
export function gitPath(path: string, separator = sep): string {
  return path.split(separator).join("/").replace(/[\\*?[\]#!]/g, "\\$&");
}

function containsProjects(dir: string): boolean {
  const within = relative(dir, PROJECTS_DIR);
  return !isAbsolute(within) && within !== ".." && !within.startsWith(".." + sep);
}

/** Resolve folder names first, then expand the template once so names are never read as rules or slots. */
export function ignoreRules(template: string): { rules: string; warnings: string[] } {
  if (INVALID_WORK_DIR) throw new UsageError(`${INVALID_WORK_DIR} in ${CONFIG_FILE} cannot contain line breaks`);
  const folders = [
    { slot: "{{projects}}", key: "projectsDir", dir: PROJECTS_DIR, exposed: "the private review notes in <project>/.continuity/" },
    { slot: "{{build}}", key: "buildDir", dir: BUILD_DIR, exposed: "generated builds" },
    { slot: "{{out}}", key: "outDir", dir: OUT_DIR, exposed: "renders" },
  ] as const;
  const warnings: string[] = [];
  const paths = new Map<string, string>();
  const omitted: string[] = [];
  for (const { slot, key, dir, exposed } of folders) {
    const path = rel(dir);
    const outside = isAbsolute(path);
    // Projects can live at the root. A broad output rule must never hide project sources.
    if (outside || (key !== "projectsDir" && (path === "." || containsProjects(dir)))) {
      const where = outside ? `outside ${WORK_ROOT}` : path === "." ? "the repo root" : "at or above the projects folder";
      warnings.push(`${key} "${WORK_CONFIG[key]}" is ${where}, so this repo's .gitignore cannot cover it: git will not ignore ${exposed} there. Point ${key} in ${CONFIG_FILE} at a folder inside the repo, or ignore them yourself`);
      omitted.push(slot);
    } else paths.set(slot, path === "." ? "" : gitPath(path));
  }
  const rules = template.split("\n")
    .filter((line) => !omitted.some((slot) => line.includes(slot)))
    .join("\n")
    .replace(/\{\{(?:projects|build|out)\}\}/g, (slot) => paths.get(slot)!);
  return { rules, warnings };
}
