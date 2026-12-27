import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { PROJECTS_DIR, WORK_ROOT, projectDir, stateDir } from "../../paths.js";

/** A portable folder must be explicitly configured and live outside all project sources. */
export function privateBoardPath(slug: string, basename: string) {
  const root = process.env.CT_BOARD_REVIEW_DIR;
  if (root === undefined) {
    const st = lstatSync(stateDir(slug), { throwIfNoEntry: false });
    if (st && !st.isDirectory()) throw Error("Board storage must be a real directory");
    return join(stateDir(slug), basename);
  }
  if (!isAbsolute(root) || !lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw Error("CT_BOARD_REVIEW_DIR must be an existing absolute directory outside the workspace");
  const dir = realpathSync(root);
  for (const base of [WORK_ROOT, PROJECTS_DIR, projectDir(slug)]) {
    const path = relative(realpathSync(base), dir);
    if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
      throw Error("CT_BOARD_REVIEW_DIR must be outside the workspace and projects directory");
  }
  return join(dir, slug + "." + basename);
}
