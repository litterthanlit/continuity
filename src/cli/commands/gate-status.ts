import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { PROJECTS_DIR, WORK_ROOT } from "../../paths.js";
import { flagBool, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { iterationForHash, readState } from "../lib/store.js";

export interface GateState {
  slug: string;
  /** Sources changed in this session (committed since it started) or uncommitted in this checkout. */
  dirty: boolean;
  /** The current sources have a passing full `ct check`. */
  passing: boolean;
  reason?: string;
}

const COMMIT_ID = /^[0-9a-f]{7,64}$/;

/** The project a repo-relative path is a source of; undefined for anything the gate does not cover. */
function projectOf(top: string, path: string): string | undefined {
  const abs = resolve(top, path);
  if (!abs.startsWith(PROJECTS_DIR + sep)) return undefined;
  const [slug, ...rest] = relative(PROJECTS_DIR, abs).split(sep);
  const file = rest.join("/");
  if (!file || file.startsWith("board/") || file.startsWith(".continuity/") || file.endsWith(".md")) return undefined;
  if (slug.startsWith("_defects") || slug === "_template") return undefined; // fixtures that are meant to fail / templates
  return slug;
}

/**
 * Paths changed by commits made here after `since`. Only commits by this checkout's committer
 * count, so a teammate's pulled work does not block this session; and with `after` (unix seconds)
 * only those committed from then on, so neither does older work pulled in under the same identity
 * (every cloud session commits as one).
 */
function committedSince(git: (args: string[]) => string, since: string, after?: string): string[] {
  let email: string | undefined;
  try {
    email = /<([^>]*)>/.exec(git(["var", "GIT_COMMITTER_IDENT"]))?.[1];
  } catch {
    /* no identity: leave the filter out */
  }
  const mine = email ? ["--fixed-strings", `--committer=<${email}>`] : [];
  const recent = after ? [`--max-age=${after}`] : []; // committer date, inclusive
  try {
    // A session that began without a commit includes the root commit itself.
    const range = since === "unborn" ? "HEAD" : `${since}..HEAD`;
    const out = git(["log", "--format=", "--name-only", "-z", "--no-merges", "--no-renames", "--root", ...mine, ...recent, range, "--", PROJECTS_DIR]);
    return out.split("\0").map((p) => p.replace(/^\n+/, "")).filter(Boolean);
  } catch {
    return []; // unknown commit (rewritten history, shallow clone): keep the uncommitted result
  }
}

function gateState(slug: string): GateState | undefined {
  if (!existsSync(`${PROJECTS_DIR}/${slug}/storyboard.json`)) return undefined;
  const scenesDir = `${PROJECTS_DIR}/${slug}/scenes`;
  if (!existsSync(scenesDir) || readdirSync(scenesDir).length === 0) {
    return { slug, dirty: true, passing: true, reason: "storyboard only — no scenes yet" };
  }
  const { combined } = sourceHash(slug);
  const it = iterationForHash(readState(slug), combined);
  const passing = Boolean(it?.gate?.ok);
  return {
    slug,
    dirty: true,
    passing,
    reason: passing ? undefined : it?.gate ? `gate failed (${it.gate.errors} errors)` : "sources changed since the last `ct check`",
  };
}

/**
 * Projects with uncommitted source changes, plus those changed by commits made here after `since`
 * (and, with `after`, no earlier than that time), and whether their current sources passed the gate.
 * A project that cannot be read fails on its own.
 */
export function gateStates(since?: string, after?: string): GateState[] {
  const git = (args: string[]) => execFileSync("git", args, { cwd: WORK_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let porcelain = "";
  let top = "";
  try {
    top = git(["rev-parse", "--show-toplevel"]).trim();
    porcelain = git(["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", PROJECTS_DIR]);
  } catch {
    return []; // not a git checkout: nothing is "being worked on"
  }
  // --no-renames in both queries reports both sides of a move, even across projects.
  const uncommitted = porcelain.split("\0").filter((e) => e.length >= 4).map((e) => e.slice(3));
  const committed = since ? committedSince(git, since, after) : [];
  const changed = new Set<string>();
  for (const path of [...uncommitted, ...committed]) {
    const slug = projectOf(top, path);
    if (slug) changed.add(slug);
  }
  const out: GateState[] = [];
  for (const slug of [...changed].sort()) {
    try {
      const state = gateState(slug);
      if (state) out.push(state);
    } catch (e) {
      out.push({ slug, dirty: true, passing: false, reason: `could not be read: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return out;
}

export const gateStatus: Command = {
  name: "gate-status",
  flags: { since: "string", after: "number", json: "boolean" },
  positionals: 0,
  summary: "Which changed projects have not passed the gate (used by the Stop hook).",
  usage: "ct gate-status [--since <commit|unborn> [--after <unix seconds>]] [--json]",
  async run(a) {
    const since = a.flags.since;
    if (since !== undefined && since !== "unborn" && (typeof since !== "string" || !COMMIT_ID.test(since))) throw new UsageError("--since needs a commit id (7 to 64 hex digits) or unborn");
    const after = a.flags.after;
    if (after !== undefined && (typeof after !== "string" || !/^\d+$/.test(after))) throw new UsageError("--after needs a time in unix seconds (digits only)");
    const states = gateStates(since, after);
    if (flagBool(a, "json")) log(JSON.stringify(states));
    else if (!states.length) log("no changed projects");
    else for (const s of states) log(`${s.passing ? "✔" : "✖"} ${s.slug}${s.reason ? ` — ${s.reason}` : ""}`);
    return states.every((s) => s.passing) ? 0 : 1;
  },
};
