import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PKG_ROOT } from "../src/paths.js";
import { libraryManifest, type LibrarySuggestion } from "../src/spec/library.js";

const slug = "new-film";
const lesson: LibrarySuggestion = {
  version: 1, title: "Keep both anchors", category: "Camera", tags: ["anchors"],
  board: "b".repeat(64), scene: "shot", from: 6, to: 42, outcome: "reference",
  principle: "Keep both ends of a path visible.", why: "The viewer can see where a change leads.",
  failure: "The crop loses the destination.", applies: "Connections between two objects",
  example: "Pan 20 pixels, then hold.", rights: "Private project study", usage: "private",
};
let root: string, dir: string, home: string, file: string;
let api: typeof import("../src/cli/lib/library.js");
let run: (slug: string | undefined, flags: Record<string, string | boolean>) => Promise<number>;
const select = (project?: string) => api.selectLibrary({ project, enabled: true, tags: lesson.tags });
let evidence = "c".repeat(64);

beforeEach(async () => {
  vi.resetModules();
  root = realpathSync(mkdtempSync(join(tmpdir(), "ct-library-test-")));
  home = join(root, "store");
  file = join(home, "library.json");
  const work = join(root, "work");
  dir = join(work, "projects", slug);
  mkdirSync(join(dir, ".continuity"), { recursive: true });
  vi.stubEnv("CT_ROOT", work);
  vi.stubEnv("CT_LIBRARY_HOME", home);
  vi.stubEnv("CT_MEMORY_HOME", join(work, "unsafe-memory"));
  for (const k of ["CT_LIBRARY", "CT_RESULT_FILE", "CT_MCP"]) vi.stubEnv(k, undefined);
  evidence = "c".repeat(64);
  vi.spyOn(await import("../src/cli/lib/library-evidence.js"), "libraryEvidence").mockImplementation(async (source, input) => ({
    ...input, source, digest: evidence, fps: 30, render: "d".repeat(64),
    still: Buffer.from("still"), comparison: Buffer.from("private comparison"),
  }));
  api = await import("../src/cli/lib/library.js");
  const { library } = await import("../src/cli/commands/library.js");
  run = (project, flags) => library.run({ _: project ? [project] : [], flags });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("ships six distinct, byte-checked studies with a real rejected route and a capped cited selection", async () => {
  const { entries } = await api.browseLibrary();
  expect(entries).toHaveLength(6);
  expect(new Set(entries.map(c => c.category)).size).toBe(6);
  expect(entries.filter(c => c.outcome === "rejected").map(c => c.id)).toEqual(["studio/passage-crop"]);
  expect(entries.every(c => c.digest.length === 64 && c.rights && c.reviewer && c.example)).toBe(true);
  const tags = ["control", "tracking", "ui", "sound", "pacing", "numbers"];
  const found = await api.selectLibrary({ tags, enabled: true });
  expect(found).toHaveLength(3);
  expect(found[0].id).toBe("studio/tempo-turn");
  expect(JSON.stringify(found)).not.toContain("base64");
  expect(await select()).toEqual([]);
  expect(existsSync(home)).toBe(false);
  expect(api.parseLibraryTags("control,tracking")).toEqual(["control", "tracking"]);
  for (const bad of ["", "a,a", "control, tracking", "bad/key"]) expect(() => api.parseLibraryTags(bad)).toThrow();
});

it("rejects malformed or ambiguous suggestions without logging private text", () => {
  expect(api.parseSuggestion(Buffer.from(JSON.stringify(lesson)))).toEqual(lesson);
  for (const patch of [{ to: 6 }, { from: -1 }, { eligibility: "Private project study" }, { reviewer: "Owner" },
    { board: "../board" }, { rights: "" }, { example: "a\nb" }, { tags: ["x","x"] }, { usage: "public" }])
    expect(() => api.parseSuggestion(Buffer.from(JSON.stringify({ ...lesson, ...patch })))).toThrow("Check the suggestion");
  expect(() => api.parseSuggestion(Buffer.from('{"version":1,"version":2}'))).toThrow("unique");
});

it("keeps suggestions out of retrieval and private approvals within their original project", async () => {
  const r = await api.suggestLibrary(slug, lesson);
  expect(readFileSync(r.comparison, "utf8")).toBe("private comparison");
  expect((await select(slug))).toEqual([]);
  expect(api.libraryQueue(slug)).toHaveLength(1);
  await expect(api.suggestLibrary(slug, lesson)).rejects.toThrow("already");
  await expect(api.preparePromotion(slug, r.id, "studio", "Curator")).rejects.toThrow("private");
  await (await api.preparePromotion(slug, r.id, "private", "Curator")).save();
  expect(await select(slug)).toMatchObject([{ id: r.id, reviewer: "Curator", scope: "private" }]);
  expect(await select()).toEqual([]);
  expect(await select("next-film")).toEqual([]);
  expect(api.libraryQueue("next-film")).toEqual([]);
  expect(existsSync(join(dir, ".continuity", "memory-project-id"))).toBe(false);
  evidence = "a".repeat(64);
  expect(await select(slug)).toEqual([]);
  expect(api.libraryQueue(slug)).toHaveLength(1);
  renameSync(dir, dir + "-old");
  mkdirSync(dir);
  expect(api.libraryQueue(slug)).toEqual([]);
  expect(() => api.prepareRemoval(slug, r.id)).toThrow("exact project");
});

it("reopens the preview and source at confirmation, refusing a stale or withdrawn proposal", async () => {
  const r = await api.suggestLibrary(slug, lesson);
  const first = await api.preparePromotion(slug, r.id, "private", "Curator");
  evidence = "a".repeat(64);
  await expect(first.save()).rejects.toThrow("comparison changed");
  evidence = r.digest;
  writeFileSync(r.comparison, "replaced");
  await expect(first.save()).rejects.toThrow("preview was replaced");
  writeFileSync(r.comparison, "private comparison");
  api.prepareRemoval(slug, r.id).save();
  await expect(first.save()).rejects.toThrow("exact project");
  expect(api.libraryQueue(slug)).toEqual([]);
});

it("shares only a scoped studio decision and withdraws it on the next lookup", async () => {
  const r = await api.suggestLibrary(slug, { ...lesson, usage: "studio", rights: "Shared under our studio licence" });
  expect(await select()).toEqual([]);
  await (await api.preparePromotion(slug, r.id, "studio", "Curator")).save();
  const picked = await select();
  expect(picked).toMatchObject([{ id: r.id, scope: "studio" }]);
  expect(JSON.stringify(picked)).not.toMatch(/createdAt|workspace|board|\.continuity/);
  expect(await select(slug)).toEqual([]);
  api.prepareRemoval(slug, r.id).save();
  expect(await select()).toEqual([]);
});

it("rejects hand-edited rights, reviewer or audience, and refuses links to owner data", async () => {
  const r = await api.suggestLibrary(slug, { ...lesson, usage: "studio" });
  await (await api.preparePromotion(slug, r.id, "private", "Curator")).save();
  const raw = readFileSync(file, "utf8");
  for (const value of [raw.replace("Private project study", "public"), raw.replace("Curator", "Stranger"),
    raw.replace('"scope": "private"', '"scope": "studio"')]) {
    writeFileSync(file, value);
    await expect(select()).rejects.toThrow("Invalid library data");
  }
  renameSync(file, file + ".backup");
  symlinkSync(file + ".backup", file);
  await expect(select()).rejects.toThrow("links");
});

it("persists local suppression across reads and bypasses all data access for blind controls", async () => {
  const id = "studio/tempo-turn";
  const get = (enabled = true) => api.selectLibrary({ tags: ["control"], enabled });
  expect(await get()).toMatchObject([{ id }]);
  api.prepareRemoval(undefined, id).save();
  expect(await get()).toEqual([]);
  expect((await api.browseLibrary()).entries).toHaveLength(5);
  api.prepareRemoval(undefined, id, true).save();
  expect(await get()).toMatchObject([{ id }]);
  vi.stubEnv("CT_LIBRARY_HOME", dir);
  await expect(get()).rejects.toThrow("outside workspaces");
  expect(await get(false)).toEqual([]);
  vi.stubEnv("CT_LIBRARY", "off");
  expect(await get()).toEqual([]);
  expect(() => api.libraryQueue(slug)).toThrow("disabled");
  await expect(api.suggestLibrary(slug, lesson)).rejects.toThrow("disabled");
  expect(() => api.prepareRemoval(undefined, id)).toThrow("disabled");
});

it("prints valid template JSON and denies owner and private operations over machine transports", async () => {
  expect(await run(undefined, { template: true })).toBe(0);
  expect(JSON.parse(vi.mocked(console.log).mock.calls.at(-1)![0])).toMatchObject({ version: 1, usage: "private" });
  await expect(run(slug, { queue: true, browse: true })).rejects.toThrow("one library operation");
  vi.stubEnv("CT_RESULT_FILE", join(root, "machine.json"));
  for (const key of ["promote", "remove", "restore"])
    await expect(run(slug, { [key]: "entry/1" })).rejects.toThrow("interactive terminal");
  vi.stubEnv("CT_MCP", "1");
  await expect(run(slug, { tags: "control" })).rejects.toThrow("studio citations");
  await expect(run(undefined, { browse: true })).rejects.toThrow("studio citations");
  await expect(run(slug, { suggest: "-" })).rejects.toThrow("studio citations");
  await expect(select(slug)).rejects.toThrow("local CLI");
});

it.runIf(process.env.CT_SLOW === "1")("checks every bundled clip's measured duration, rate and sound coverage", () => {
  const folder = join(PKG_ROOT, "templates/library");
  const { entries } = libraryManifest.parse(JSON.parse(readFileSync(join(folder, "index.json"), "utf8")));
  for (const study of entries) {
    const file = join(folder, study.id.split("/")[1] + ".mp4");
    const info = JSON.parse(execFileSync(process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe",
      ["-v", "error", "-show_entries", "stream=codec_type,r_frame_rate,nb_frames", "-of", "json", file], { encoding: "utf8" }));
    expect(info.streams[0]).toMatchObject({ r_frame_rate: study.fps + "/1", nb_frames: String(study.to - study.from) });
    expect(info.streams.length).toBe(study.category === "Sound" ? 2 : 1);
  }
});
