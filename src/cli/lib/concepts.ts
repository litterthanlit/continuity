import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { PROJECTS_DIR, projectDir, stateDir, WORK_ROOT } from "../../paths.js";
import { conceptReviewSchema, conceptSetSchema, validateReview, type ConceptReview, type ConceptSet } from "../../spec/concepts.js";
import { UsageError } from "./args.js";
import { handoff } from "./concept-handoff.js";
import { inspectStudies } from "./concept-media.js";
import { conceptPage } from "./concept-page.js";
import { appendDecision, readDecisions } from "./decisions.js";
import { benchmarks } from "./launch.js";
import { recallMemory } from "./memory.js";
import { verifyPrivateFile } from "./private-files.js";
import { withStateLock } from "./store.js";

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const pointer = z.strictObject({ revision: z.uuid(), digest: hash, review: hash.optional() });
type Pointer = z.infer<typeof pointer>;
const choice = z.strictObject({
  version: z.literal(1), digest: hash, choice: z.string().min(1).max(64),
  reason: z.string().max(1000).refine(s => !!s.trim() && !s.includes("\0"), "Give a reason for the choice."),
});
const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
const base = (slug: string) => join(stateDir(slug), "concepts");
const active = (slug: string) => join(base(slug), "current.json");

function directory(p: string, create = false) {
  if (create && !stat(p)) mkdirSync(p, { mode: 0o700 });
  if (!stat(p)?.isDirectory()) throw new UsageError("Expected an existing directory without links at " + p);
}

function bytes(file: string, limit = 512 * 1024) {
  const valid = (s?: ReturnType<typeof stat>) => s?.isFile() && s.nlink === 1 && s.size > 0 && s.size <= limit;
  if (!valid(stat(file))) throw new UsageError("Expected a non-empty local file without links, up to " + limit + " bytes at " + file);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!valid(fstatSync(fd))) throw new UsageError("File changed during import.");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

function read<T>(schema: z.ZodType<T>, file: string): T {
  const raw = bytes(file);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); }
  catch { throw new UsageError("Expected a UTF-8 JSON file."); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new UsageError(parsed.error.issues.slice(0, 5).map(i => i.path.join(".") + " · " + i.message).join("\n"));
  return parsed.data;
}

function write(file: string, data: Buffer | string) {
  writeFileSync(file, data, { flag: "wx", mode: 0o600 });
}

function briefOf(slug: string) {
  for (let dir = projectDir(slug); dir !== WORK_ROOT; dir = dirname(dir)) {
    if (dirname(dir) === dir) throw new UsageError("Use a project inside this workspace.");
    directory(dir);
  }
  const brief = bytes(join(projectDir(slug), "brief.md")).toString("utf8");
  if (!brief.trim()) throw new UsageError("Write the project brief first.");
  return brief;
}

export function conceptBrief(slug: string, tags?: string[]) {
  const brief = briefOf(slug);
  const prompts = [
    "Begin with the user's decision. Keep the control and the changing state in view together.",
    "Begin with an unexpected consequence. Trace the evidence backwards to its cause.",
    "Play two possible outcomes side by side. Make the choice resolve the difference.",
  ];
  const memory = tags ? (process.env.CT_MEMORY === "off" ? [] : recallMemory(slug, tags)) : undefined;
  return {
    brief, benchmarks, prompts,
    template: {
      version: 1, title: "", audience: "", benefit: "", proof: "", cta: "", budget: "",
      aspect: "16:9", theme: "litt-light", duration: 30,
      routes: ["a", "b", "c"].map(id => ({
        id, title: "", premise: "", opening: "", mechanism: "", action: "", turn: "", payoff: "",
        feeling: "", visualRule: "", rhythm: "", sound: "", cost: "", risk: "",
        profile: "editorial" as const, clip: id + ".mp4", posterAt: 1,
      })),
    } satisfies ConceptSet,
    instructions: [
      "Use the prompts as starting points. Replace any that do not fit. Invent three product-specific stories, changing the opening, mechanism, turn and viewer question.",
      "Remove the logo and the costliest shot. Reject any idea that no longer proves this product's benefit. Let at least one route challenge the obvious demonstration.",
      "Fix one audience, benefit, proof source, CTA, budget, aspect and film duration across the set.",
      "Render the riskiest moment of each as an equally long, silent H.264 MP4 (2–8s, yuv420p, 12–60fps, up to 8 MiB). Pick a readable posterAt in seconds.",
      "Author concepts.json and the three clips together outside production. Keep the manifest shareable. Give an independent critic only the tests, public brief and review template.",
    ],
    ...(memory && {
      memory,
      challenges: memory.map(m => ({
        id: m.id,
        question: "For each route, privately explain the fit or justify an exception. Remove it if it weakens the proof. Keep these notes out of the comparison.",
      })),
    }),
  };
}

function product(slug: string) {
  const assets = join(projectDir(slug), "assets");
  if (!stat(assets)) return null;
  directory(assets);
  const file = join(assets, "product.json");
  return stat(file) ? sha(bytes(file, 8 << 20)) : null;
}

// A fresh import is a fresh screening, even when reusing an earlier set. Replaying
// a downloaded choice against it must fail. Preserve the normalized media as evidence.
function capture(slug: string, revision: string, dir: string) {
  const brief = briefOf(slug);
  const set = read(conceptSetSchema, join(dir, "concepts.json"));
  const media = set.routes.map(r => ({
    video: bytes(join(dir, r.clip), 8 << 20), poster: bytes(join(dir, r.id + ".jpg"), 4 << 20),
  }));
  const digest = sha(json([slug, revision, brief, product(slug), set, media.map(m => [sha(m.video), sha(m.poster)])]));
  // Re-importing the same pitches or moving their poster frames cannot erase an owner's say.
  const comparison = sha(json([slug, brief, set.routes.map(r => json([r.premise, r.mechanism])).sort()]));
  const page = conceptPage(set, digest, media.map(m => ({
    video: "data:video/mp4;base64," + m.video.toString("base64"),
    poster: "data:image/jpeg;base64," + m.poster.toString("base64"),
  })));
  return { brief, set, digest, page, comparison };
}

function activate(slug: string, value: Pointer) {
  const temp = join(base(slug), randomUUID() + ".tmp");
  verifyPrivateFile(active(slug), temp);
  write(temp, json(value));
  renameSync(temp, active(slug));
}

export function screen(slug: string, file: string) {
  briefOf(slug);
  const source = resolve(file);
  const set = read(conceptSetSchema, source);
  directory(stateDir(slug), true);
  directory(base(slug), true);
  verifyPrivateFile(active(slug));
  const scratch = mkdtempSync(join(tmpdir(), "ct-studies-"));
  try {
    for (const r of set.routes) write(join(scratch, r.clip), bytes(join(dirname(source), r.clip), 8 << 20));
    const posters = inspectStudies(scratch, set);
    return publish(slug, set, scratch, posters);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function publish(slug: string, set: ConceptSet, scratch: string, posters: Buffer[]) {
  const revision = randomUUID();
  const dir = join(base(slug), revision);
  directory(dir, true);
  const manifest = join(dir, "concepts.json");
  const template = join(dir, "review-template.json");
  const index = join(dir, "index.html");
  verifyPrivateFile(manifest, template, index, ...set.routes.flatMap(r => [join(dir, r.clip), join(dir, r.id + ".jpg")]));
  write(manifest, json(set));
  for (const r of set.routes) write(join(dir, r.clip), bytes(join(scratch, r.clip), 8 << 20));
  set.routes.forEach((r, i) => write(join(dir, r.id + ".jpg"), posters[i]));
  const { page, digest } = capture(slug, revision, dir);
  write(index, page);
  write(template, json({
    version: 1, digest, independent: false, watched: false,
    routes: set.routes.map(({ id }) => ({
      id, specificity: "", logoSwap: "", recall: "", surprise: "", weakness: "", verdict: "",
    })),
  }));
  // Only publish after all three decode. A broken replacement leaves the current selection intact.
  return withStateLock(slug, () => {
    activate(slug, { revision, digest });
    return summary(dir, set, { revision, digest });
  });
}

function summary(dir: string, set: ConceptSet, current: Pointer, review?: ConceptReview) {
  const revise = review?.routes.filter(r => r.verdict === "revise").map(r => r.id) ?? [];
  const stage = !review ? "needs-review" : revise.length ? "revise" : !review.watched ? "needs-playback" : "choose";
  return {
    digest: current.digest, stage, page: join(dir, "index.html"), template: join(dir, "review-template.json"),
    studies: set.routes.map(r => ({ id: r.id, poster: join(dir, r.id + ".jpg"), clip: join(dir, r.clip) })),
    review: current.review ? join(dir, current.review + ".json") : null,
    coverage: review ? (review.watched ? "playback" : "sampled") : null,
    revise,
  };
}

const critique = z.strictObject({ at: z.iso.datetime(), nonce: z.uuid(), review: conceptReviewSchema });

function verified(slug: string) {
  const current = read(pointer, active(slug));
  const dir = join(base(slug), current.revision);
  directory(dir);
  const { brief, digest, set, page, comparison } = capture(slug, current.revision, dir);
  if (digest !== current.digest || !bytes(join(dir, "index.html"), 52 << 20).equals(Buffer.from(page)))
    throw new UsageError("The brief, product, studies or page changed. Import and review a fresh comparison.");
  let review: ConceptReview | undefined;
  if (current.review) {
    const file = join(dir, current.review + ".json");
    verifyPrivateFile(file);
    const saved = read(critique, file);
    if (sha(json(saved)) !== current.review || saved.review.digest !== digest) throw new UsageError("The concept review changed.");
    review = saved.review;
    validateReview(set, review);
  }
  for (const name of ["state.json", "decisions.jsonl"]) {
    const path = join(stateDir(slug), name);
    const info = stat(path);
    if (!info) continue;
    if (!info.isFile() || info.nlink !== 1) throw new UsageError("Expected private project files without links.");
    verifyPrivateFile(path);
  }
  const { decisions, damaged } = readDecisions(slug);
  if (damaged.length) throw new UsageError("Repair damaged creative records before choosing a concept.");
  const choices = decisions.filter(d => d.kind === "concept");
  const ownerDecided = choices.some(d => d.comparison === comparison && d.by === "owner");
  const selected = choices.findLast(d => d.digest === digest && d.review === current.review);
  const status = {
    ...summary(dir, set, current, review),
    ...(selected && { stage: selected.choice === "none" ? "rejected" : "selected" }),
    decision: selected ? { id: selected.id, choice: selected.choice, by: selected.by } : null,
  };
  return { dir, brief, set, current, status, comparison, ownerDecided };
}

type Screening = ReturnType<typeof verified>;
function locked<T>(slug: string, fn: (s: Screening) => T) {
  briefOf(slug);
  directory(stateDir(slug));
  directory(base(slug));
  verifyPrivateFile(active(slug));
  return withStateLock(slug, () => fn(verified(slug)));
}

export const conceptStatus = (slug: string) => locked(slug, s => s.status);

export function reviewConcepts(slug: string, file: string) {
  const review = read(conceptReviewSchema, file);
  return locked(slug, ({ dir, set, current }) => {
    if (review.digest !== current.digest) throw new UsageError("Review does not match the current comparison.");
    validateReview(set, review);
    const text = json({ at: new Date().toISOString(), nonce: randomUUID(), review });
    const next = { ...current, review: sha(text) };
    const dest = join(dir, next.review + ".json");
    verifyPrivateFile(dest);
    write(dest, text);
    activate(slug, next);
    return summary(dir, set, next, review);
  });
}

export function prepareChoice(slug: string, file: string, by: "owner" | "agent") {
  const draft = read(choice, file);
  const { digest, reason: words, choice: id } = draft;
  const preview = locked(slug, ({ current, set, status, ownerDecided }) => {
    if (digest !== current.digest) throw new UsageError("Choice does not match the current comparison.");
    if (!current.review) throw new UsageError("Get an independent review of all three studies before choosing.");
    const route = set.routes.find(r => r.id === id);
    if (id !== "none" && !route) throw new UsageError("Choose a route in this comparison or none.");
    if (route && status.revise.length) throw new UsageError("Rework flagged routes before choosing, or reject all three.");
    if (route && status.coverage !== "playback") throw new UsageError("Sampled critique only. Get an independent full viewing first.");
    if (by === "agent" && ownerDecided) throw new UsageError("An agent cannot replace an owner's choice.");
    return { title: route?.title ?? "Reject all three", status, review: current.review };
  });
  // Release the lock during the terminal prompt. Check the same evidence and latest decision again on save.
  return {
    title: preview.title, words, id, digest,
    save: () => locked(slug, ({ current, status, comparison, ownerDecided }) => {
      if (json(read(choice, file)) !== json(draft)) throw new UsageError("The draft changed. Review it again.");
      if (by === "agent" && ownerDecided) throw new UsageError("An agent cannot replace an owner's choice.");
      if (current.digest !== digest || current.review !== preview.review || status.decision?.id !== preview.status.decision?.id)
        throw new UsageError("Comparison, critique or choice changed. Review again.");
      const record = appendDecision(slug, { kind: "concept", digest, comparison, review: preview.review, choice: id, by, words });
      return { digest, id: record.id, choice: id, by };
    }),
  };
}

export function develop(slug: string, target: string) {
  return locked(slug, ({ status, set, brief }) => {
    const pick = status.decision;
    if (!pick || pick.choice === "none" || status.revise.length || status.coverage !== "playback")
      throw new UsageError("Choose one reviewed route before development.");
    const plan = handoff(set, pick.choice);
    const dir = projectDir(target);
    if (!/^[a-z][a-z0-9-]*$/.test(target) || dirname(dir) !== PROJECTS_DIR || stat(dir))
      throw new UsageError("Use a fresh lowercase project name. Existing work is never replaced.");
    mkdirSync(dir, { mode: 0o700 });
    write(join(dir, "brief.md"), brief);
    write(join(dir, "direction.json"), json(plan.direction));
    write(join(dir, "treatment.md"), plan.treatment);
    write(join(dir, "storyboard.json"), json(plan.storyboard));
    return { ...pick, digest: status.digest, dir };
  });
}
