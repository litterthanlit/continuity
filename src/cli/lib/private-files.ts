import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { devNull } from "node:os";
import { basename, dirname, join } from "node:path";
import { rel } from "../../paths.js";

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
      ? git("ls-files", "--error-unmatch").status === 0
        ? `${rel(target)} must be untracked and ignored by Git, and it is tracked: run \`git rm --cached ${rel(target)}\``
        : `${rel(target)} must be untracked and ignored by Git (ct init adds the rule)`
      : `git check-ignore failed: ${(check.error?.message ?? (check.stderr || `signal ${check.signal}`)).trim().replace(/\s+/g, " ")}`;
    throw new Error(`Cannot verify that ${basename(file)} stays private: ${why}.`);
  }
}
