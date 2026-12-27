import { isUtf8 } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { sourceHash } from "../../build/hash.js";
import { projectDir, stateDir, WORK_ROOT } from "../../paths.js";
import { revisionSchema } from "../../spec/revision.js";
import { UsageError } from "./args.js";
import { verifyPrivateFile } from "./private-files.js";
import { validReview } from "./review.js";
import { iterationDir, readState, statePath, withStateLock } from "./store.js";

export const revisionHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const info = (p: string) => lstatSync(p, { throwIfNoEntry: false });

export function regularFile(path: string) {
  const stat = info(path);
  if (!stat?.isFile() || stat.nlink !== 1) throw new UsageError("Expected a regular file without links at " + path);
  return stat;
}

export function realDirectory(path: string) {
  if (!info(path)?.isDirectory()) throw new UsageError("Expected a directory without links at " + path);
}

// Do not follow links when hashing, copying or loading a proposed revision.
// Keep evidence and local dependencies out of the candidate's source tree.
export function checkProject(slug: string) {
  const root = projectDir(slug);
  for (let dir = root; dir !== WORK_ROOT; dir = dirname(dir)) {
    if (dirname(dir) === dir) throw new UsageError("Use a project inside this workspace.");
    realDirectory(dir);
  }
  if (info(stateDir(slug))) realDirectory(stateDir(slug));
  function visit(dir: string) {
    for (const name of readdirSync(dir)) {
      if (name === ".continuity" || name === "node_modules") continue;
      const path = join(dir, name);
      if (info(path)?.isDirectory()) visit(path);
      else regularFile(path);
    }
  }
  visit(root);
  regularFile(join(root, "storyboard.json"));
}

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const source = z.string().regex(/^[0-9a-f]{12}$/);
const project = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/);
const evidence = z.strictObject({
  slug: project, iteration: z.int().positive(), source, editorial: z.string(),
  render: sha, draft: z.boolean(),
});
export type Evidence = z.infer<typeof evidence>;

/** Reopen the current iteration without ever creating one or trusting a 'latest' link. */
export function reviewedFilm(slug: string) {
  checkProject(slug);
  const message = "Run a passing ct check, ct render and ct review for the current " + slug + " sources first.";
  if (!info(statePath(slug))) throw new UsageError(message);
  regularFile(statePath(slug));
  const it = readState(slug).iterations.at(-1);
  if (!it?.complete || it.gate?.ok !== true || it.gate.errors !== 0 || !it.render?.digest || !it.render.file.endsWith(".mp4") ||
      !Number.isSafeInteger(it.n) || it.n <= 0 || it.hash !== sourceHash(slug).combined)
    throw new UsageError(message);
  const dir = iterationDir(slug, it.n);
  realDirectory(dirname(dir));
  realDirectory(dir);
  const video = it.render.draft ? "render-draft.mp4" : "render.mp4";
  const path = join(dir, video);
  regularFile(path);
  regularFile(join(dir, "review.json"));
  const review = validReview(slug, dir, it.hash);
  if (!review || review.video !== video || review.digest !== it.render.digest) throw new UsageError(message);
  const identity = evidence.parse({
    slug, iteration: it.n, source: it.hash, editorial: review.editorial, render: review.digest, draft: it.render.draft,
  });
  return { identity, path, audio: review.audio?.present === true };
}

const candidate = z.string().regex(/^[a-z][a-z0-9-]*-revision-[a-f0-9]{12}$/);
const reference = z.strictObject({ master: project, board: sha, animatic: sha, decisions: sha });
const event = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("pin"), by: z.literal("owner"), base: evidence, request: revisionSchema, planning: reference.nullable() }),
  z.strictObject({ kind: z.literal("unlock"), by: z.literal("owner"), pin: z.uuid() }),
  z.strictObject({ kind: z.literal("create"), base: evidence, candidate, pin: z.uuid().nullable(), request: revisionSchema, storyboard: sha }),
  z.strictObject({ kind: z.literal("verify"), candidate, film: evidence, ok: z.boolean(), comparison: z.uuid(), digest: sha }),
  z.strictObject({ kind: z.literal("undo"), candidate }),
]);
type Event = z.infer<typeof event>;
const schema = z.strictObject({ id: z.uuid(), at: z.iso.datetime(), event, previous: sha.nullable() });
type Row = z.infer<typeof schema>;
const file = (slug: string) => join(stateDir(slug), "revisions.jsonl");

function privateLog(fd: number) {
  const stat = fstatSync(fd);
  if (!stat.isFile() || stat.nlink !== 1) throw Error("Revision history requires a regular file without links.");
  if (process.platform !== "win32" && stat.mode & 0o077) throw Error("Restrict revision history to the file owner.");
  return stat;
}

// Keep the parsing and transition rules identical when replaying and appending.
// In particular, a valid hash chain alone cannot identify an omitted owner lock.
function replay(slug: string, pending?: Row) {
  const path = file(slug);
  const ids = new Set<string>(), names = new Set<string>(), comparisons = new Set<string>();
  let head: string | null = null;
  let pin: (Extract<Event, { kind: "pin" }> & { id: string }) | undefined;
  const candidates = new Map<string, Extract<Event, { kind: "create" }>>();
  const results = new Map<string, Extract<Event, { kind: "verify" }>>();
  function apply(row: Row) {
    const e = row.event;
    if (ids.has(row.id) || row.previous !== head || ("base" in e && e.base.slug !== slug))
      throw Error("Revision history is duplicated, out of order or belongs to a different project.");
    ids.add(row.id);
    if (e.kind === "pin") {
      if (pin || e.request.edits.length) throw Error("Invalid pin in revision history.");
      pin = { ...e, id: row.id };
    } else if (e.kind === "unlock") {
      if (pin?.id !== e.pin) throw Error("Unmatched unlock in revision history.");
      pin = undefined;
    } else if (e.kind === "create") {
      if (names.has(e.candidate) || e.candidate === slug) throw Error("Reused candidate in revision history.");
      if (e.pin !== (pin?.id ?? null) || (pin && (!isDeepStrictEqual(pin.base, e.base) ||
          pin.request.locks.some(lock => !e.request.locks.some(l => isDeepStrictEqual(l, lock))))))
        throw Error("Candidate does not preserve the active revision pin.");
      names.add(e.candidate);
      candidates.set(e.candidate, e);
    } else if (e.kind === "undo") {
      if (!candidates.delete(e.candidate)) throw Error("Unmatched undo in revision history.");
      results.delete(e.candidate);
    } else {
      const job = candidates.get(e.candidate);
      if (!job || job.pin !== (pin?.id ?? null) || e.film.slug !== e.candidate ||
          e.film.draft !== job.base.draft || comparisons.has(e.comparison))
        throw Error("Invalid verification in revision history.");
      comparisons.add(e.comparison);
      results.set(e.candidate, e);
    }
    head = revisionHash(row);
  }
  let stat;
  if (info(stateDir(slug))) realDirectory(stateDir(slug));
  if (info(path)) {
    regularFile(path);
    verifyPrivateFile(path);
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let bytes;
    try {
      stat = privateLog(fd);
      bytes = readFileSync(fd);
    } finally { closeSync(fd); }
    if (!isUtf8(bytes)) throw Error("Invalid encoding in revision history.");
    const lines = bytes.toString("utf8").split("\n");
    if (lines.pop() !== "") throw Error("Incomplete revision history. Recover it before continuing.");
    for (const [i, line] of lines.entries()) {
      let row: Row;
      // JSON and schema diagnostics may quote private words from the request.
      try { row = schema.parse(JSON.parse(line)); }
      catch { throw Error("Invalid revision history at line " + (i + 1) + ". Recover it before continuing."); }
      apply(row);
    }
  }
  if (pending) {
    if (head !== pending.previous) throw Error("Revision history changed. Inspect the new state first.");
    apply(pending);
  }
  return { state: { head, pin, candidates, results }, stat };
}

export function history(slug: string) {
  return replay(slug).state;
}

export function record(slug: string, previous: string | null, change: Event, recheck: () => void) {
  const parsed = schema.safeParse({ id: randomUUID(), at: new Date().toISOString(), event: change, previous });
  if (!parsed.success) throw Error("Invalid revision record.");
  const row = parsed.data;
  realDirectory(stateDir(slug));
  return withStateLock(slug, () => {
    const { stat } = replay(slug, row);
    recheck();
    realDirectory(stateDir(slug));
    verifyPrivateFile(file(slug));
    const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    const fd = openSync(file(slug), stat ? flags : flags | constants.O_CREAT | constants.O_EXCL, 0o600);
    try {
      const now = privateLog(fd);
      if (stat && (now.dev !== stat.dev || now.ino !== stat.ino || now.size !== stat.size || now.ctimeMs !== stat.ctimeMs))
        throw Error("Revision history changed. Inspect the new state first.");
      appendFileSync(fd, JSON.stringify(row) + "\n", { flush: true });
      return row.id;
    } finally { closeSync(fd); }
  });
}
