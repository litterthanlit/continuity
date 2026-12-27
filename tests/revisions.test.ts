import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PKG_ROOT } from "../src/paths.js";
import type { RevisionRequest } from "../src/spec/revision.js";

const slug = "short";
const locks: RevisionRequest = { version: 1, locks: [{ scene: "a", kind: "timing" }], edits: [] };
const request: RevisionRequest = {
  version: 1, locks: [{ scene: "a", kind: "picture", from: 4, to: 24 }],
  edits: [{ scene: "b", frames: -15, at: 2.5 }, { scene: "c", frames: 15 }],
};
let root: string, dir: string;
let api: typeof import("../src/cli/lib/revisions.js");
const project = (name: string) => join(root, "projects", name);
const put = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value));
beforeEach(async () => {
  vi.resetModules();
  root = realpathSync(mkdtempSync(join(tmpdir(), "ct-revise-")));
  vi.stubEnv("CT_ROOT", root);
  vi.stubEnv("CT_MCP", undefined);
  vi.stubEnv("CT_RESULT_FILE", undefined);
  dir = project(slug);
  mkdirSync(join(dir, "scenes"), { recursive: true });
  put(join(dir, "storyboard.json"), {
    title: "Test", format: { aspect: "16:9", fps: 30 },
    scenes: ["a", "b", "c"].map(id => ({ id, duration: 2, intent: "Test shot", text: { title: "Hello" } })),
  });
  writeFileSync(join(dir, "brief.md"), "Brief");
  writeFileSync(join(dir, "scenes/a.tsx"), "test scene");
  api = await import("../src/cli/lib/revisions.js");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

async function reviewed(name = slug, draft = false, audio = true, media?: Buffer) {
  const { currentIteration, updateIteration } = await import("../src/cli/lib/store.js");
  const { editorialHash, digest } = await import("../src/cli/lib/review.js");
  const it = currentIteration(name);
  const video = draft ? "render-draft.mp4" : "render.mp4";
  const path = join(it.dir, video);
  writeFileSync(path, media ?? "Test render of " + name);
  const hash = digest(path);
  const at = new Date().toISOString();
  put(join(it.dir, "review.json"), {
    video, hash: it.record.hash, editorial: editorialHash(name), digest: hash, audio: { present: audio },
  });
  updateIteration(name, it.n, {
    gate: { deep: true, ok: true, errors: 0, warnings: 0, at },
    render: { file: "out/" + video, draft, digest: hash, at },
  });
  return { path, hash };
}

async function create() {
  const result = await api.createRevision(slug, request);
  if (!("candidate" in result)) throw Error(result.conflicts.join());
  return result;
}

it("plans without evidence or side effects, but refuses to edit an unreviewed film", async () => {
  const { result } = await api.planFor(slug, request);
  expect(result).toMatchObject({ ok: true, master: slug, pin: null, frames: 180, projectedFrames: 180 });
  expect(existsSync(join(dir, ".continuity"))).toBe(false);
  await expect(create()).rejects.toThrow("ct check");
  await reviewed(slug, false, false);
  await expect(api.preparePin(slug, { ...locks, locks: [{ scene: "a", kind: "audio" }] })).rejects.toThrow("No audio");
  const refused = await api.createRevision(slug, { ...request, edits: request.edits.slice(0, 1) });
  expect(refused.ok).toBe(false);
  expect(readdirSync(join(root, "projects"))).toEqual([slug]);
});

it("isolates edits, excludes private files, requires matching renders and preserves the original through undo", async () => {
  for (const f of ["notes.md", "scenes/.secrets", "scenes/private.md"]) writeFileSync(join(dir, f), "private");
  const { path, hash } = await reviewed();
  const { candidate, dir: edit } = await create();
  expect(readdirSync(edit).sort()).toEqual(["brief.md", "scenes", "storyboard.json"]);
  expect(readdirSync(join(edit, "scenes"))).toEqual(["a.tsx"]);
  const durations = (folder: string) => JSON.parse(readFileSync(join(folder, "storyboard.json"), "utf8")).scenes.map((s: {duration: number}) => s.duration);
  expect(durations(dir)).toEqual([2, 2, 2]);
  expect(durations(edit)).toEqual([2, 1.5, 2.5]);
  await expect(api.reopenRevision(slug, candidate)).rejects.toThrow("ct check");
  await reviewed(candidate, true);
  await expect(api.reopenRevision(slug, candidate)).rejects.toThrow("same render quality");
  await reviewed(candidate);
  expect((await api.reopenRevision(slug, candidate)).plan.ok).toBe(true);
  expect((await api.revisionStatus(slug)).candidates[0].state).toBe("pending");
  expect(api.undoRevision(slug, candidate)).toMatchObject({ active: slug, original: { render: hash }, path });
  expect(existsSync(edit)).toBe(true);
  await expect(api.reopenRevision(slug, candidate)).rejects.toThrow("No active candidate");
  expect((await api.revisionStatus(slug)).candidates).toEqual([]);
});

it("invalidates old proposals and unions owner protections until the owner unlocks", async () => {
  const { path } = await reviewed();
  const old = await create();
  const pin = await (await api.preparePin(slug, locks)).save();
  await expect(api.reopenRevision(slug, old.candidate)).rejects.toThrow("lock set changed");
  const next = await create();
  expect(next.ranges.map(r => r.kind)).toEqual(["timing", "picture"]);
  const blocked = await api.createRevision(slug, { ...request, edits: [{ scene: "a", frames: -15 }, { scene: "b", frames: 15 }] });
  expect(blocked.ok).toBe(false);
  expect(blocked.conflicts).toContain("Locked timing of a would change.");
  expect(() => api.prepareUnlock(slug, "wrong")).toThrow("active pin");
  writeFileSync(path, "unrelated render");
  await expect(api.planFor(slug, request)).rejects.toThrow("ct check");
  const status = await api.revisionStatus(slug);
  expect(status.pin?.current).toBe(false);
  expect(status.candidates.every(c => c.state === "stale")).toBe(true);
  expect(() => api.undoRevision(slug, next.candidate)).toThrow("ct check");
  api.prepareUnlock(slug, pin).save();
  expect((await api.revisionStatus(slug)).pin).toBeNull();
});

it("checks source, editorial and storyboard identity even after a fresh render", async () => {
  await reviewed();
  const { candidate } = await create();
  writeFileSync(join(project(candidate), "storyboard.json"), readFileSync(join(dir, "storyboard.json")));
  await reviewed(candidate);
  await expect(api.reopenRevision(slug, candidate)).rejects.toThrow("outside the plan");
  writeFileSync(join(dir, "brief.md"), "Updated brief");
  await expect(create()).rejects.toThrow("ct check");
  await reviewed();
  writeFileSync(join(dir, "scenes/a.tsx"), "changed");
  await expect(create()).rejects.toThrow("ct check");
  symlinkSync(join(root, "outside"), join(dir, "unsafe"));
  await expect(create()).rejects.toThrow("without links");
});

it("requires a Git-ignored destination, cleans up failed candidates and accepts the current init rules", async () => {
  execFileSync("git", ["init", "-q"], { cwd: root });
  const ignore = join(root, ".gitignore");
  writeFileSync(ignore, "projects/*/.continuity/\n");
  await reviewed();
  await expect(create()).rejects.toThrow("untracked and ignored");
  expect(readdirSync(join(root, "projects"))).toEqual([slug]);
  writeFileSync(ignore, readFileSync(join(PKG_ROOT, "templates/init/gitignore"), "utf8").replaceAll("{{projects}}", "projects"));
  const { candidate } = await create();
  expect(candidate).toMatch(/^edit-short-revision-/);
});

it("refuses ambiguous flags, machine pinning and MCP writes", async () => {
  const { revise } = await import("../src/cli/commands/revise.js");
  const run = (flags: Record<string, string>) => revise.run({ _: [slug], flags });
  await expect(run({ plan: "a", verify: "b" })).rejects.toThrow("one revision");
  await expect(run({ board: "b" })).rejects.toThrow("--board");
  vi.stubEnv("CT_RESULT_FILE", join(root, "result"));
  await expect(run({ pin: "a" })).rejects.toThrow("interactive terminal");
  await expect(run({ unlock: "a" })).rejects.toThrow("interactive terminal");
  vi.stubEnv("CT_MCP", "1");
  await expect(run({ create: "-" })).rejects.toThrow("MCP");
  await expect(run({ plan: "a" })).rejects.toThrow("MCP");
});

it("revalidates the archived page, both film identities and the candidate render in status", async () => {
  const { history, record, reviewedFilm } = await import("../src/cli/lib/revision-store.js");
  const { digest } = await import("../src/cli/lib/review.js");
  await reviewed();
  const { candidate } = await create();
  const { path } = await reviewed(candidate);
  const comparison = randomUUID();
  const folder = join(dir, ".continuity", "revisions", comparison);
  mkdirSync(folder, { recursive: true });
  const page = join(folder, "index.html");
  writeFileSync(page, "offline review");
  record(slug, history(slug).head, {
    kind: "verify", comparison, candidate, digest: digest(page), film: reviewedFilm(candidate).identity, ok: true,
  }, () => {});
  const status = async () => (await api.revisionStatus(slug)).candidates[0];
  expect(await status()).toMatchObject({ state: "matched", page });
  writeFileSync(page, "tampered page");
  expect(await status()).toMatchObject({ state: "stale" });
  expect(await status()).not.toHaveProperty("page");
  writeFileSync(page, "offline review");
  writeFileSync(path, "tampered mp4");
  expect(await status()).toMatchObject({ state: "stale" });
});

it("looks up the board on the campaign master and rejects changed cut sources without recreating a variant", async () => {
  const { loadCampaign, prepareVariant } = await import("../src/cli/lib/campaign.js");
  const boards = await import("../src/cli/lib/board-artifact.js");
  const load = (name: string) => JSON.parse(readFileSync(join(PKG_ROOT, "projects/tempo", name + ".json"), "utf8"));
  const manifest = load("campaign");
  for (const cut of manifest.cuts) {
    delete cut.music;
    delete cut.sound;
  }
  put(join(dir, "storyboard.json"), load("storyboard"));
  put(join(dir, "campaign.json"), manifest);
  const plan = (await loadCampaign(slug)).find(p => p.seconds === 15 && p.aspect === "16:9")!;
  const variant = prepareVariant(slug, plan);
  await reviewed(variant);
  const req: RevisionRequest = { version: 1, locks: [{ scene: "set", kind: "picture" }], edits: [] };
  const ref = "a".repeat(64);
  const snapshot = vi.spyOn(boards, "currentBoardSnapshot").mockImplementation(() => { throw Error("No saved board"); });
  await expect(api.preparePin(variant, req, ref)).rejects.toThrow("No saved board");
  expect(snapshot).toHaveBeenCalledWith(slug, ref);
  const projects = readdirSync(join(root, "projects"));
  writeFileSync(join(dir, "brief.md"), "Updated master");
  await expect(api.preparePin(variant, req, ref)).rejects.toThrow("no longer matches");
  expect(readdirSync(join(root, "projects"))).toEqual(projects);
  expect(snapshot).toHaveBeenCalledTimes(1);
});

it.runIf(process.env.CT_SLOW === "1")("rebuilds the protected interval through the CLI and publishes a current offline comparison", async () => {
  // Synthetic delivery and gate records keep this integration test independent
  // of HyperFrames. Both source builds, the browser and the decoder are real.
  put(join(root, "projects/package.json"), { type: "module" });
  for (const id of ["a", "b", "c"]) {
    writeFileSync(join(dir, "scenes", id + ".tsx"), `
      import { scene, Stage, Headline } from "continuity";
      export default scene({
        view: ({ text }) => <Stage bg="solid"><Headline ct="title">{text.title}</Headline></Stage>,
        motion: m => { m.enter("title", "fade", { at: 0 }); },
      });`);
  }
  const file = join(root, "movie.mp4");
  execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
    "-v", "error", "-f", "lavfi", "-i", "color=black:s=1920x1080:r=30:d=6",
    "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-pix_fmt", "yuv420p", file,
  ]);
  const clip = readFileSync(file);
  await reviewed(slug, false, false, clip);
  const result = await api.createRevision(slug, { ...request, locks: [
    { scene: "a", kind: "picture", from: 4, to: 7 }, { scene: "a", kind: "timing" }, { scene: "a", kind: "copy" },
  ] });
  if (!("candidate" in result)) throw Error(result.conflicts.join());
  await reviewed(result.candidate, false, false, clip);
  const data = execFileSync(process.execPath, [
    join(PKG_ROOT, "bin/ct.mjs"), "revise", slug, "--verify", result.candidate,
  ], { encoding: "utf8", env: { ...process.env, CT_ROOT: root }, timeout: 90_000 });
  const checked = JSON.parse(data);
  expect(checked.ok).toBe(true);
  expect(checked.checks).toHaveLength(3);
  expect(readFileSync(checked.page, "utf8")).toContain("Revision review · Proposal");
  expect((await api.revisionStatus(slug)).candidates[0]).toMatchObject({ state: "matched", page: checked.page });
}, 120_000);
