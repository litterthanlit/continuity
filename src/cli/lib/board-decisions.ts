/** A private decision log, distinct from production iterations, feedback and agent verdicts. */
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { projectDir } from "../../paths.js";
import { ASPECTS } from "../../spec/storyboard.js";
import { pastAnimatic, readAnimatic } from "../commands/animatic.js";
import { UsageError } from "./args.js";
import { assertCurrent, type BoardArtifact } from "./board-artifact.js";
import { critiqueStatus } from "./board-critique.js";
import { privateBoardPath } from "./board-private.js";
import { verifyPrivateFile } from "./private-files.js";
import { digest, editorialHash } from "./review.js";

export const scopes = ["all", "look", "composition", "timing"] as const;
export type Scope = (typeof scopes)[number];
export type Selection = { scope: Scope; panel?: string };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const short = z.string().regex(/^[0-9a-f]{8}$/);
const target = z.strictObject({
  key: z.string().regex(/^(look|timing|panel:[a-z][a-z0-9-]*)$/),
  revision: sha,
  rev: short.nullable(),
});
const entry = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  at: z.iso.datetime(),
  by: z.literal("operator"),
  slug: z.string(),
  cut: z.int().positive().nullable(),
  aspect: z.enum(Object.keys(ASPECTS)),
  board: short,
  digest: sha,
  review: sha.nullable(),
  animatic: sha.nullable(),
  decision: z.enum(["approve", "reject", "undo"]),
  targets: z.array(target).min(1),
  undoes: z.uuid().nullable(),
  reason: z.string().nullable(),
});
type Entry = z.infer<typeof entry>;
export type Choice = Entry["decision"];

const logPath = (slug: string) => privateBoardPath(slug, "board-decisions.jsonl");

// A damaged or partial record might be a rejection or undo. Never silently resurrect an approval.
function history(a: BoardArtifact) {
  const file = logPath(a.slug);
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return [];
  if (!info.isFile() || info.nlink !== 1) throw Error("Board decisions require a regular file with no other links");
  verifyPrivateFile(file);
  const raw = readFileSync(file, "utf8");
  if (raw && !raw.endsWith("\n")) throw Error("Incomplete board decision log. Recover it before continuing.");
  const ids = new Set<string>();
  const records = raw
    .split("\n")
    .slice(0, -1)
    .map((line, i) => {
      try {
        const row = entry.parse(JSON.parse(line));
        if (
          row.slug !== a.slug ||
          ids.has(row.id) ||
          (row.decision === "undo") !== !!row.undoes ||
          (row.decision === "approve" && (!row.review || (row.targets.some((t) => t.key === "timing") && !row.animatic)))
        )
          throw Error();
        ids.add(row.id);
        // Do not expose private reasons in errors, agent results or any review artifact.
        const { reason: _reason, ...safe } = row;
        return safe;
      } catch {
        throw Error("Invalid board decision at line " + (i + 1) + ". Recover the private log before continuing.");
      }
    });
  return records.filter((r) => r.aspect === a.view.aspect && r.cut === (a.view.seconds ?? null));
}

// These are explanations, never a shortcut to carrying timing approval to a different edit.
type Movie = NonNullable<ReturnType<typeof readAnimatic>>;
function timingChanges(previous: Movie, next: Movie) {
  function marks(movie: Movie, i: number) {
    const { shots, fps } = movie;
    const s = shots[i],
      left = shots[i - 1],
      right = shots[i + 1];
    return {
      motion: hash([fps, s.to - s.from, s.camera, s.movement, s.poses.map((f) => f - s.from), s.beats.map((b) => [b.label, b.frame - s.from])]),
      joins: hash([left?.id, left?.transition, left?.to, s.from, s.to, s.transition, right?.id, right?.from]),
      cues: hash(s.cues.map((c) => [c, c.frame - s.from])),
    };
  }
  const changes = [];
  for (const [i, shot] of next.shots.entries()) {
    const j = previous.shots.findIndex((s) => s.id === shot.id);
    if (j === -1) changes.push({ panel: shot.id, changes: ["added"] });
    else {
      const was = marks(previous, j),
        now = marks(next, i);
      const changed = (["motion", "joins", "cues"] as const).filter((key) => was[key] !== now[key]);
      if (changed.length) changes.push({ panel: shot.id, changes: changed });
    }
  }
  for (const shot of previous.shots) {
    if (!next.shots.some((s) => s.id === shot.id)) changes.push({ panel: shot.id, changes: ["removed"] });
  }
  return changes;
}

export function reviewStatus(a: BoardArtifact, selection: Selection) {
  const { scope, panel } = selection;
  if (panel !== undefined && !a.panels.some((p) => p.id === panel))
    throw new UsageError("Choose a panel in this cut: " + a.panels.map((p) => p.id).join(", "));
  const records = history(a);
  const active: typeof records = [];
  for (const row of records) {
    if (row.decision !== "undo") active.push(row);
    else if (active.pop()?.id !== row.undoes) throw Error("Inconsistent board decision history. Check the private log.");
  }
  const critique = critiqueStatus(a);
  const movie = readAnimatic(a);
  const { storyboard: sb, aspect, seconds } = a.view;
  const style = hash([
    sb.theme,
    sb.type,
    sb.register,
    editorialHash(a.slug),
    ...["theme.ts", "direction.json"].map((name) => {
      const file = join(projectDir(a.slug), name);
      return existsSync(file) ? digest(file) : null;
    }),
  ]);
  function subject(key: string, revision: string | null, rev: string | null = null) {
    const record = active.findLast((r) => r.targets.some((t) => t.key === key));
    const prior = record?.targets.find((t) => t.key === key);
    const state = !record ? "pending" : prior?.revision !== revision ? "stale" : record.decision === "approve" ? "approved" : "rejected";
    return { key, revision, rev, state, decisionId: record?.id ?? null };
  }
  const panels = a.panels.map((p) => {
    const scene = sb.scenes.find((s) => s.id === p.scene)!;
    // Retime and reorder reopen timing. An unchanged composition can still be used.
    const images = p.images.map((name) => digest(join(a.dir, name)));
    const revision = hash([style, p.id, p.scene, p.picture, p.rev, scene.intent, scene.type, scene.register, images]);
    return { id: p.id, scene: p.scene, ...subject("panel:" + p.id, revision, p.rev) };
  });
  const look = { ...subject("look", hash([style, panels[0].revision])), reference: panels[0].id };
  const timing = subject("timing", movie ? hash([a.digest, movie.digest]) : null);
  const timed = active.findLast((r) => r.decision === "approve" && r.targets.some((t) => t.key === "timing"));
  const previous = movie && timed?.animatic && timed.animatic !== movie.digest ? pastAnimatic(a.slug, timed.animatic) : undefined;
  const selected =
    scope === "look"
      ? [look]
      : scope === "composition"
        ? panels.filter((p) => !panel || p.id === panel)
        : scope === "timing"
          ? [timing]
          : [look, ...panels, timing];
  const blockers = [...critique.blockers];
  if (scope === "all" || scope === "timing") {
    if (!movie) blockers.push("Run ct animatic for this cut and aspect, then watch it.");
    else if (movie.shots.some((s) => s.source === "missing")) blockers.push("The animatic has missing shots.");
  }
  const approved = critique.ready && !blockers.length && selected.every((s) => s.state === "approved");
  return {
    scope,
    panel,
    approved,
    blockers,
    critique,
    look,
    panels,
    timing,
    timingChanges: previous && movie ? timingChanges(previous, movie) : [],
    selected: selected.map(({ key, revision, rev }) => ({ key, revision, rev })),
    board: a.id,
    digest: a.digest,
    page: join(a.dir, "index.html"),
    aspect,
    cut: seconds ?? null,
    animatic: movie ? { digest: movie.digest, page: movie.page, video: movie.video } : null,
    history: records,
    undoable: active.at(-1)?.id ?? null,
  };
}

type Review = ReturnType<typeof reviewStatus>;

export function prepareChoice(status: Review, decision: Choice) {
  if (decision === "undo") {
    const prior = status.history.find((r) => r.id === status.undoable);
    if (!prior || prior.digest !== status.digest) throw new UsageError("No previous decision to undo on this board.");
    return { undoes: prior.id, targets: prior.targets };
  }
  if (decision === "approve" && (!status.critique.ready || !status.critique.review || status.blockers.length))
    throw Error("Before approving, resolve the review blockers. " + status.blockers.join(" "));
  const targets = status.selected.map((t) => {
    if (!t.revision) throw new UsageError("No current animatic. Use --scope composition or --scope look to review the board alone.");
    return { ...t, revision: t.revision };
  });
  return { undoes: null, targets };
}

/** Lock only after the prompt. Abort on any change to the review, evidence or decision history. */
export function saveChoice(a: BoardArtifact, status: Review, decision: Choice, reason: string | null) {
  const file = logPath(a.slug);
  const lock = file + ".lock";
  verifyPrivateFile(file, lock);
  try {
    closeSync(openSync(lock, "wx", 0o600));
  } catch {
    throw Error("Cannot lock the private board decision log. Check for another review in progress.");
  }
  try {
    const current = reviewStatus(a, { scope: status.scope, panel: status.panel });
    if (JSON.stringify(current) !== JSON.stringify(status)) throw Error("Review changed during confirmation. Reopen it before deciding.");
    const choice = prepareChoice(current, decision);
    const row = entry.parse({
      version: 1,
      id: randomUUID(),
      at: new Date().toISOString(),
      by: "operator",
      slug: a.slug,
      cut: current.cut,
      aspect: current.aspect,
      board: a.id,
      digest: a.digest,
      review: current.critique.review,
      animatic: current.animatic?.digest ?? null,
      decision,
      ...choice,
      reason,
    });
    const line = JSON.stringify(row).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
    assertCurrent(a);
    const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.nlink !== 1) throw Error("Board decisions require a regular file with no other links");
      if (process.platform !== "win32" && info.mode & 0o077) throw Error("Restrict board decisions to the file owner before writing.");
      appendFileSync(fd, line + "\n", { flush: true });
    } finally {
      closeSync(fd);
    }
    return row.id;
  } finally {
    unlinkSync(lock);
  }
}
