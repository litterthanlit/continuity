import { randomUUID } from "node:crypto";
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { verifyPrivateFile } from "./private-files.js";
import { sourceEntries, sourceHash } from "../../build/hash.js";
import { projectDir, stateDir } from "../../paths.js";
import { countBySeverity, type Finding } from "../../spec/findings.js";

/**
 * Iteration store. Every distinct version of a project's sources (storyboard,
 * scenes, theme, assets + engine) is an iteration with its own evidence folder.
 * Agents compare iterations, keep the best one, and can revert to it.
 */
export interface IterationRecord {
  n: number;
  hash: string;
  createdAt: string;
  gate?: { deep?: boolean; ok: boolean; errors: number; warnings: number; at: string };
  render?: { file: string; draft: boolean; at: string; digest?: string };
  review?: { playback: import("./review.js").Playback; digest: string; editorial: string };
  release?: { digest: string; editorial: string; at: string; justification?: string };
  scores?: Record<string, number>;
  note?: string;
  /**
   * The snapshot holds every hashed file; absent on iterations recorded by older versions, which
   * kept a fixed list.
   */
  complete?: true;
}

export interface ProjectState {
  iterations: IterationRecord[];
  best?: number;
  verdicts: Array<{ a: number; b: number; winner: number; reason: string; at: string }>;
}

const pad = (n: number) => String(n).padStart(3, "0");

export function statePath(slug: string) {
  return join(stateDir(slug), "state.json");
}

export function readState(slug: string): ProjectState {
  const p = statePath(slug);
  if (!existsSync(p)) return { iterations: [], verdicts: [] };
  const s = JSON.parse(readFileSync(p, "utf8")) as ProjectState;
  s.verdicts ??= [];
  return s;
}

// Reserve the names before a score or decision can publish an additional copy of the words.
function stateWriter(slug: string, privateWords: boolean) {
  mkdirSync(stateDir(slug), { recursive: true });
  const file = statePath(slug);
  const tmp = `${file}.${randomUUID()}.tmp`;
  if (privateWords) verifyPrivateFile(file, tmp);
  return (s: ProjectState) => {
    try {
      writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  };
}

const hasPrivateWords = (s: ProjectState) => s.iterations.some((it) => it.note || it.release?.justification) || s.verdicts.some((v) => v.reason);

export function writeState(slug: string, s: ProjectState) {
  stateWriter(slug, Boolean(hasPrivateWords(s)))(s);
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));

/**
 * Serialize read-modify-write of state.json across processes (parallel
 * scene-builders all record evidence into the same project).
 */
function withStateLock<T>(slug: string, fn: () => T): T {
  mkdirSync(stateDir(slug), { recursive: true });
  const lock = join(stateDir(slug), "state.lock");
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      closeSync(openSync(lock, "wx"));
      break;
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > 30_000) rmSync(lock, { force: true }); // stale
      } catch {
        /* raced with the holder releasing it */
      }
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${lock}`);
      Atomics.wait(sleeper, 0, 0, 25);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Read, change and write state.json under the lock. If `fn` throws, nothing is written. */
export function updateState<T>(slug: string, fn: (state: ProjectState) => T): T {
  return withStateLock(slug, () => {
    const state = readState(slug);
    const save = stateWriter(slug, true);
    const out = fn(state);
    save(state);
    return out;
  });
}

export function iterationDir(slug: string, n: number) {
  return join(stateDir(slug), "iterations", pad(n));
}

/** What iterations without `complete` recorded. */
const LEGACY_SNAPSHOT = ["storyboard.json", "campaign.json", "direction.json", "sound.json", "scenes", "lib", "theme.ts", "assets"];

/** The iteration matching the project's current sources (created on first use). */
export function currentIteration(slug: string): { n: number; dir: string; record: IterationRecord; isNew: boolean } {
  return withStateLock(slug, () => currentIterationUnlocked(slug));
}

function currentIterationUnlocked(slug: string): { n: number; dir: string; record: IterationRecord; isNew: boolean } {
  const state = readState(slug);
  const { combined } = sourceHash(slug);
  const last = state.iterations[state.iterations.length - 1];
  if (last && last.hash === combined) {
    return { n: last.n, dir: iterationDir(slug, last.n), record: last, isNew: false };
  }
  const n = (last?.n ?? 0) + 1;
  const dir = iterationDir(slug, n);
  // A write of state.json that would be refused is refused here, before any source is copied.
  const save = stateWriter(slug, Boolean(hasPrivateWords(state)));
  // Nothing records this number yet: a snapshot under it was left by a run that died.
  rmSync(join(dir, "src"), { recursive: true, force: true });
  mkdirSync(join(dir, "src"), { recursive: true });
  for (const name of sourceEntries(projectDir(slug))) {
    cpSync(join(projectDir(slug), name), join(dir, "src", name), { recursive: true });
  }
  const record: IterationRecord = { n, hash: combined, createdAt: new Date().toISOString(), complete: true };
  state.iterations.push(record);
  save(state);
  return { n, dir, record, isNew: true };
}

export function updateIteration(slug: string, n: number, patch: Partial<IterationRecord>) {
  withStateLock(slug, () => {
    const state = readState(slug);
    const rec = state.iterations.find((i) => i.n === n);
    if (!rec) throw new Error(`iteration ${n} not found`);
    Object.assign(rec, patch);
    writeState(slug, state);
  });
}

export function writeFindings(dir: string, name: string, findings: Finding[]) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(findings, null, 2) + "\n");
}

export function readFindings(dir: string, name: string): Finding[] {
  const p = join(dir, name);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Finding[]) : [];
}

/** The newest iteration recorded for these sources (a hash recurs after an undo or a restore). */
export function iterationForHash(state: ProjectState, hash: string): IterationRecord | undefined {
  return state.iterations.findLast((i) => i.hash === hash);
}

export interface CheckRecord {
  iteration: number;
  /** Where the findings were written; null when nothing was recorded. */
  findingsFile: string | null;
  /** The findings to report (with `sources-changed` added when the sources moved). */
  findings: Finding[];
  /** The sources changed while the check ran: nothing was recorded. */
  stale: boolean;
}

/**
 * Store a check's findings and, for a full check, its gate result on the iteration of the sources
 * that were audited. `builtHash` is the build's hash, taken before the audit: if the sources on
 * disk no longer match it, the result belongs to an earlier version and nothing is recorded.
 */
export function recordCheck(slug: string, builtHash: string, findings: Finding[], scene?: string, deep = false): CheckRecord {
  const it = currentIteration(slug);
  if (it.record.hash !== builtHash) {
    const changed: Finding = {
      source: "check",
      rule: "sources-changed",
      severity: "error",
      message: "the project's sources changed while the check was running, so this result is for an earlier version and was not recorded",
      suggestion: `run \`npx ct check ${slug}\` again`,
    };
    return { iteration: it.n, findingsFile: null, findings: [...findings, changed], stale: true };
  }
  const name = scene ? `findings-${scene}.json` : "findings.json";
  writeFindings(it.dir, name, findings);
  const c = countBySeverity(findings);
  if (!scene) updateIteration(slug, it.n, { release: undefined, gate: { deep, ok: c.errors === 0, errors: c.errors, warnings: c.warnings, at: new Date().toISOString() } });
  return { iteration: it.n, findingsFile: join(it.dir, name), findings, stale: false };
}

/**
 * Restore a previous iteration's sources into the project (for "keep the best"). What is on disk
 * is kept first as an iteration of its own, and its number returned as `saved`: the edit hook only
 * lints, so sources edited since the last check, still or sheet have no snapshot yet.
 *
 * `unsaved` names entries left as they are because iteration `n` was recorded before they were
 * snapshotted. Top-level entries are removed and copied whole, so a symlink is replaced, never
 * followed.
 */
export function restoreIteration(slug: string, n: number): { saved: number; unsaved: string[] } {
  const src = join(iterationDir(slug, n), "src");
  if (!existsSync(src)) throw new Error(`iteration ${n} has no source snapshot`);
  const { n: saved, dir: savedDir, isNew } = currentIteration(slug);
  const complete = readState(slug).iterations.find((i) => i.n === n)?.complete === true;
  const recorded = new Set(sourceEntries(src));
  const current = new Set(sourceEntries(projectDir(slug)));
  const names = new Set([...current, ...recorded]);
  // "Kept as iteration `saved`" has to hold for markdown too. It does not move the hash, so an
  // existing snapshot can hold older text, and a folder of only markdown is in no snapshot though
  // iteration `n` may replace it. Hashed files are identical, so only unhashed ones change here.
  for (const name of names) {
    const from = join(projectDir(slug), name);
    if ((isNew && current.has(name)) || !existsSync(from)) continue;
    const copy = join(savedDir, "src", name);
    // removed first: cpSync refuses to copy a symlink onto one with the same target
    rmSync(copy, { recursive: true, force: true });
    cpSync(from, copy, { recursive: true });
  }
  const unsaved: string[] = [];
  for (const name of names) {
    // A legacy snapshot never held this, so its absence does not mean the iteration lacked it.
    if (!complete && !recorded.has(name) && !LEGACY_SNAPSHOT.includes(name)) {
      unsaved.push(name);
      continue;
    }
    const to = join(projectDir(slug), name);
    rmSync(to, { recursive: true, force: true });
    if (recorded.has(name)) cpSync(join(src, name), to, { recursive: true });
  }
  if (complete && sourceHash(slug).project !== sourceHash(slug, src).project) {
    throw new Error(`restored sources differ from iteration ${n}; what was there before is kept as iteration ${saved}`);
  }
  return { saved, unsaved: unsaved.sort() };
}
