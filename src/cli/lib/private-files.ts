import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { devNull } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { rel, WORK_ROOT } from "../../paths.js";

// Look on disk, including linked worktrees. A caller's GIT_DIR may refer to a different project.
function inGitWorkspace(dir: string): boolean {
  for (let root = dir; ; root = dirname(root)) {
    const marker = join(root, ".git");
    if (statSync(marker, { throwIfNoEntry: false })?.isFile() || existsSync(join(marker, "HEAD"))) return true;
    if (dirname(root) === root) return false;
  }
}

function ownGitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // A commit hook inherits its caller's index, repository and temporary `git -c` overrides.
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT"]) delete env[name];
  return env;
}

const shellWord = (word: string) => (/^[\w./,:@%+=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

/** Why Git would commit `name` in `dir`, and what to do. A folder outside this repo gets no rule from ct init. */
function exposed(dir: string, name: string, tracked: boolean): string {
  const within = relative(realpathSync(WORK_ROOT), dir);
  const outside = within === ".." || within.startsWith(".." + sep) || isAbsolute(within);
  const path = rel(join(dir, name));
  const untrack = outside ? `git -C ${shellWord(dir)} rm --cached ${shellWord(name)}` : `git rm --cached ${shellWord(path.split(sep).join("/"))}`;
  const rule = outside ? "add a rule for it to the .gitignore of the repository that holds it" : "ct init adds the rule";
  return `${path} must be untracked and ignored by Git` + (tracked ? `, and it is tracked: run \`${untrack}\`` : ` (${rule})`);
}

/** Check every destination and temporary file before writing private words. Parent directories must exist. */
export function verifyPrivateFile(file: string, ...temporary: string[]) {
  for (const target of [file, ...temporary]) {
    const dir = realpathSync(dirname(target));
    if (!inGitWorkspace(dir)) continue;
    // Require a workspace exclusion. A personal excludes file may be present only for this invocation.
    // Keep the index check: even an ignored path is unsafe if it is already tracked.
    const git = (...args: string[]) => spawnSync("git", ["-c", `core.excludesFile=${devNull}`, ...args, "--", basename(target)], {
      cwd: dir, env: ownGitEnv(), encoding: "utf8",
    });
    const check = git("check-ignore", "--quiet");
    if (check.status === 0) continue;
    // check-ignore answers 1 for a tracked file too, and no ignore rule would help that one.
    const why = check.status === 1
      ? exposed(dir, basename(target), git("ls-files", "--error-unmatch").status === 0)
      : `git check-ignore failed: ${(check.error?.message ?? (check.stderr || `signal ${check.signal}`)).trim().replace(/\s+/g, " ")}`;
    throw new Error(`Cannot verify that ${basename(file)} stays private: ${why}.`);
  }
}
