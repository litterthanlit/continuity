import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// Exercise the real resolver, draft build, storage, digest and CLI. Only replace
// the two browser captures here. The stdio test exercises actual pictures.
const root = mkdtempSync(join(tmpdir(), "ct-board-archive-"));
const prior = process.env.CT_ROOT;
let api: typeof import("../src/cli/lib/board-artifact.js");
const project = (slug: string) => join(root, "projects", slug);
vi.mock("../src/cli/lib/browser.js", () => ({
  screenshotHtml: (html: string, file: string) => writeFileSync(file, html),
}));
vi.mock("../src/cli/lib/frames.js", () => ({
  captureFrames: (_slug: string, times: number[], dir: string, prefix: string) => {
    mkdirSync(dir, { recursive: true });
    return times.map((t) => {
      const file = join(dir, prefix + "-" + t.toFixed(3) + ".png");
      writeFileSync(file, "picture " + t);
      return { t, file };
    });
  },
}));
beforeAll(async () => {
  process.env.CT_ROOT = root;
  api = await import("../src/cli/lib/board-artifact.js");
}, 60_000);
afterAll(() => {
  if (prior === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = prior;
  rmSync(root, { recursive: true, force: true });
});
function setup(slug: string) {
  cpSync("tests/fixtures/ledgerly", project(slug), { recursive: true });
  return api.boardArtifact(slug);
}

it("reopens frozen evidence, distinguishes editorial changes and accepts late private feedback", async () => {
  const slug = "later";
  const a = await setup(slug);
  expect((await api.boardArtifact(slug)).digest).toBe(a.digest);
  api.assertCurrent(a);
  writeFileSync(join(project(slug), "brief.md"), "Different audience");
  expect(() => api.assertCurrent(a)).toThrow(/changed/);
  const next = await api.boardArtifact(slug);
  expect(next.digest).not.toBe(a.digest);
  expect(api.pastBoard(slug, a.digest).id).toBe(a.id);
  const { feedback } = await import("../src/cli/commands/feedback.js");
  const flags = { board: a.digest, panel: "move-the-date", at: "0", words: "  PRIVATE late feedback  " };
  const save = (extra = {}) => feedback.run({ _: [slug], flags: { ...flags, ...extra } });
  await expect(save({ panel: "no-such-panel" })).rejects.toThrow(/No such panel/);
  await expect(save({ at: "5" })).rejects.toThrow(/outside/);
  await expect(save({ board: "c".repeat(64) })).rejects.toThrow(/No matching/);
  await expect(save({ animatic: "d".repeat(64) })).rejects.toThrow(/either/);
  expect(await save()).toBe(0);
  const state = join(project(slug), ".continuity");
  expect(existsSync(join(state, "state.json"))).toBe(false);
  const note = JSON.parse(readFileSync(join(state, "decisions.jsonl"), "utf8"));
  expect(note).toMatchObject({ words: flags.words, time: 0, planning: { board: a.digest, panel: flags.panel, rev: a.panels[0].rev } });
  expect(note.cut).toBeUndefined();
  api.assertCurrent(next);
  for (const name of ["index.html", "view.json"]) expect(readFileSync(join(next.dir, name), "utf8")).not.toContain("PRIVATE");
}, 60_000);

it.each(["index.html", "board.png", "frames/pose-0.500.png", "source/board/art/track.svg"])(
  "rejects changed archived %s",
  async (file) => {
    const a = await setup(file.replace(/[^a-z]/g, ""));
    appendFileSync(join(a.dir, file), "changed");
    expect(() => api.assertCurrent(a)).toThrow(/evidence changed/);
    expect(() => api.pastBoard(a.slug, a.digest)).toThrow(/evidence changed/);
    await expect(api.boardArtifact(a.slug)).rejects.toThrow(/evidence changed/);
  },
  60_000,
);
