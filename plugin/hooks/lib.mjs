// Shared by the Continuity plugin hooks: find the repo's installed `ct` and its layout.
// Every hook is a silent no-op in repos that don't use Continuity.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const projectRoot = () => process.env.CLAUDE_PROJECT_DIR || process.cwd();

/** The nearest `node_modules/.bin/ct` at or above the project root. */
export function findCt(root = projectRoot()) {
  for (let dir = root; ; dir = dirname(dir)) {
    for (const name of process.platform === "win32" ? ["ct.cmd", "ct"] : ["ct"]) {
      const bin = join(dir, "node_modules", ".bin", name);
      if (existsSync(bin)) return bin;
    }
    if (dirname(dir) === dir) return null;
  }
}

/** The repo's Continuity root (nearest continuity.json) and projects dir. */
export function layout(root = projectRoot()) {
  for (let dir = root; ; dir = dirname(dir)) {
    const cfg = join(dir, "continuity.json");
    if (existsSync(cfg)) {
      let projectsDir = "projects";
      try {
        projectsDir = JSON.parse(readFileSync(cfg, "utf8")).projectsDir || projectsDir;
      } catch {
        /* defaults */
      }
      return { root: dir, projectsDir };
    }
    if (dirname(dir) === dir) return null;
  }
}

// The commit each session started from and when, so the Stop gate also covers what the session committed.
const sessionDir = () => join(tmpdir(), "continuity-sessions");
const sessionFile = (sessionId, root) => join(sessionDir(), createHash("sha256").update(`${root}\0${sessionId}`).digest("hex"));
const isCommit = (s) => /^[0-9a-f]{7,64}$/.test(s);

/** `{ commit, time }` (unix seconds) recorded for this session, or null. */
export function sessionBase(sessionId, root) {
  if (typeof sessionId !== "string" || !sessionId) return null;
  try {
    const [commit, time, ...rest] = readFileSync(sessionFile(sessionId, root), "utf8").trim().split(" ");
    return (commit === "unborn" || isCommit(commit)) && /^\d+$/.test(time ?? "") && !rest.length ? { commit, time: Number(time) } : null;
  } catch {
    return null;
  }
}

/** Record HEAD and the time for this session. The first record wins, so a resumed session keeps its base. */
export function recordSessionBase(sessionId, root) {
  if (typeof sessionId !== "string" || !sessionId) return;
  try {
    const now = Math.floor(Date.now() / 1000);
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root, encoding: "utf8", timeout: 10_000 });
    // Exit 1 means HEAD has no commit yet. A non-repo exits 128 and gets no record.
    const head = result.status === 1 ? "unborn" : result.stdout?.trim();
    if (head !== "unborn" && !isCommit(head)) return;
    mkdirSync(sessionDir(), { recursive: true });
    writeFileSync(sessionFile(sessionId, root), `${head} ${now}`, { flag: "wx" });
  } catch {
    /* already recorded, or tmp is not writable: a hook must never break a session */
  }
}

export function runCt(bin, args, cwd, timeout) {
  return spawnSync(bin, args, { cwd, encoding: "utf8", timeout, shell: process.platform === "win32" });
}

export async function readInput() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}
