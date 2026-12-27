import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { privateBoardPath } from "./board-private.js";
import { UsageError } from "./args.js";
import { assertCurrent, type BoardArtifact } from "./board-artifact.js";
import { inspectBoard, pictureFrames } from "./board-critique-checks.js";
import { verifyPrivateFile } from "./private-files.js";

const prose = z.string().refine((s) => !!s.trim());
const critique = z.strictObject({
  version: z.literal(1),
  project: z.string(),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  independent: z.literal(true),
  viewed: z.literal(true),
  story: prose,
  originality: prose,
  keep: prose,
  disposition: z.enum(["present", "revise"]),
  panels: z.array(
    z.strictObject({
      panel: z.string(),
      frame: z.number().int().nonnegative(),
      observation: prose,
      severity: z.enum(["keep", "warning", "blocker"]),
      change: z.string(),
    }),
  ),
});
const record = z.strictObject({
  id: z.number().int().positive(),
  at: z.iso.datetime(),
  critique,
});
type Critique = z.infer<typeof critique>;

/** Do not echo private text or unknown JSON keys in error messages, including via MCP. */
function validate(a: BoardArtifact, input: unknown): Critique {
  const parsed = critique.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".") || "critique");
    throw new UsageError("Invalid or incomplete board critique. Check the template fields " + fields.join(", "));
  }
  const c = parsed.data;
  if (c.project !== a.slug || c.digest !== a.digest)
    throw new UsageError("Different project or stale board. Inspect the current images again.");
  const remaining = new Map(a.panels.map((p) => [p.id, p]));
  for (const note of c.panels) {
    const p = remaining.get(note.panel);
    if (!p) throw new UsageError("Unknown or repeated panel. Give one observation per panel.");
    remaining.delete(p.id);
    if (!pictureFrames(p).includes(note.frame)) throw new UsageError("Cite an image frame shown for " + p.id);
    if (note.severity !== "keep" && !note.change.trim()) throw new UsageError("Give a concrete change for " + p.id);
  }
  if (remaining.size) throw new UsageError("Missing observations for " + [...remaining.keys()].join(", "));
  const revise = c.panels.some((p) => p.severity === "blocker");
  if (revise !== (c.disposition === "revise")) throw new UsageError("Use revise for a blocker and present only when no blockers remain.");
  return c;
}

function reviews(a: BoardArtifact, create = false) {
  const parent = privateBoardPath(a.slug, "board-critiques"),
    dir = join(parent, a.digest);
  for (const path of [parent, dir]) {
    if (create) mkdirSync(path, { recursive: true, mode: 0o700 });
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return { dir, last: 0 };
    if (!stat.isDirectory()) throw Error("Board critiques require real directories.");
  }
  const ids = readdirSync(dir)
    .filter((f) => /^[1-9]\d*\.json$/.test(f))
    .map((f) => parseInt(f, 10));
  const last = Math.max(0, ...ids);
  if (!Number.isSafeInteger(last + 1)) throw Error("Invalid board critique number");
  return { dir, last };
}

function save(a: BoardArtifact, c: Critique) {
  const { dir, last } = reviews(a, true);
  // Exclusive creation allocates the next number even with concurrent writers.
  // During an incomplete write the reader reports a damaged review, never a pass.
  for (let id = last + 1; ; id++) {
    const path = join(dir, id + ".json");
    verifyPrivateFile(path);
    assertCurrent(a);
    try {
      writeFileSync(path, JSON.stringify({ id, at: new Date().toISOString(), critique: c }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      return path;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}

/** Privacy boundary for sign-off, board status and MCP. No critic's words cross it. */
export function critiqueStatus(a: BoardArtifact) {
  const { dir, last } = reviews(a);
  const closed = (reason: string) => ({ ready: false, blockers: [reason], disposition: null, review: null });
  if (!last) return closed("An independent visual critique is needed for this board.");
  try {
    const file = join(dir, last + ".json");
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) throw Error();
    verifyPrivateFile(file);
    const bytes = readFileSync(file);
    const saved = record.parse(JSON.parse(bytes.toString("utf8")));
    if (saved.id !== last) throw Error();
    // Image inspection ran at submission. The artifact digest includes every image.
    const c = validate(a, saved.critique);
    const blockers = c.panels.filter((p) => p.severity === "blocker").map((p) => "Revise " + p.panel + " at frame " + p.frame + ".");
    const review = createHash("sha256").update(bytes).digest("hex");
    return { ready: !blockers.length, blockers, review, disposition: c.disposition };
  } catch {
    return closed("The latest board critique is damaged. Review the board again.");
  }
}

export async function reviewBoard(a: BoardArtifact, text?: string) {
  let submission: Critique | undefined;
  if (text !== undefined) {
    let input: unknown;
    try {
      input = JSON.parse(text);
    } catch {
      throw new UsageError("The critique must be a JSON object matching the template.");
    }
    submission = validate(a, input);
  }
  const diagnostics = await inspectBoard(a);
  let saved: string | undefined;
  if (submission) {
    const blockers = new Set(submission.panels.filter((p) => p.severity === "blocker").map((p) => p.panel));
    for (const d of diagnostics)
      if (d.severity === "blocker" && !blockers.has(d.panel)) throw new UsageError("Missing or unusable evidence blocks " + d.panel);
    saved = save(a, submission);
  }
  const { aspect, fps, frames, seconds } = a.view.board;
  const panels = a.panels.map((p) => ({
    id: p.id,
    scene: p.scene,
    from: p.from,
    to: p.to,
    picture: p.picture,
    intent: a.view.storyboard.scenes.find((s) => s.id === p.scene)?.intent,
    focus: p.focus,
    artDirection: p.artDirection,
    staging: p.poses.map(({ frame, focus, items }) => ({
      frame, focus: focus ?? p.focus,
      items: Object.entries(items).map(([id, it]) => ({ id, box: it.box, layer: it.layer, bend: it.bend })),
    })),
    question: p.question,
    camera: p.camera,
    sound: p.sound,
    imageFrames: pictureFrames(p),
    images: p.images.map((image) => join(a.dir, image)),
  }));
  const template = {
    version: 1,
    project: a.slug,
    digest: a.digest,
    independent: false,
    viewed: false,
    story: "",
    originality: "",
    keep: "",
    disposition: null,
    panels: panels.map((p) => ({ panel: p.id, frame: p.imageFrames[0], observation: "", severity: null, change: "" })),
  };
  return {
    ok: true,
    digest: a.digest,
    aspect,
    seconds: seconds ?? null,
    fps,
    frames,
    saved,
    page: join(a.dir, "index.html"),
    image: join(a.dir, "board.png"),
    panels,
    diagnostics,
    template,
    status: critiqueStatus(a),
    instructions: [
      "Use a fresh critic who did not design these shots. Inspect the sequence, then every image at full size and phone width.",
      "Set independent and viewed true only after that review. Assess the story, originality and what to keep.",
      "Give one observation per panel. Cite an image frame, or the start frame for a missing picture.",
      "Use keep, warning or blocker. Give a concrete change for each warning or blocker. Include every blocking diagnostic.",
      "Use revise if any panel has a blocker, otherwise present. A recommendation never grants approval.",
    ],
  };
}
