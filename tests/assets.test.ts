import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { parseBoard } from "../src/spec/board.js";

const root = mkdtempSync(join(tmpdir(), "ct-art-"));
vi.stubEnv("CT_ROOT", root);
const { assets, inspectAssets } = await import("../src/cli/commands/assets.js");
const { loadBoard } = await import("../src/cli/lib/board.js");
const { boardPage } = await import("../src/cli/lib/board-page.js");
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const req = { kind: "illustration", brief: "A copper <wing> at dusk" };
const pin = {
  ...req, source: "Original drawing", rights: "Credit the illustrator",
  file: "assets/wing.svg", sha256: createHash("sha256").update("drawing").digest("hex"),
};
function setup(slug: string, entry?: object, target = "open.wing") {
  const dir = join(root, "projects", slug);
  mkdirSync(join(dir, "board"), { recursive: true });
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "storyboard.json"), JSON.stringify({
    title: "Flight", format: { fps: 30, aspect: "16:9" },
    scenes: [{ id: "open", duration: 2, intent: "Take off", elements: [{ id: "wing", role: "media" }] }],
  }));
  writeFileSync(join(dir, "board/board.json"), JSON.stringify({
    version: 1, assets: entry && { [target]: entry },
    panels: [{
      id: "fly", scene: "open",
      frames: [{ at: 0, place: { wing: [0, 0, 25, 30] } }, { at: 1, place: { wing: [-10, 0, 60, 10] } }],
      layouts: { "4:5": [{ at: "start", place: { wing: [0, 0, 100, 100] } }] },
    }],
  }));
  return dir;
}

it("offers an incomplete list before production and refuses to certify it", async () => {
  setup("work");
  expect(await inspectAssets("work")).toMatchObject({
    valid: true, ready: false,
    items: [{ target: "open.wing", needs: ["brief", "source", "rights note", "file", "pin"] }],
  });
  const quiet = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(await assets.run({ _: ["work"], flags: {} })).toBe(0);
    expect(await assets.run({ _: ["work"], flags: { require: true } })).toBe(1);
  } finally { quiet.mockRestore(); }
});

it("sizes each layout at its widest and tallest poses and notices file drift", async () => {
  const dir = setup("draw", pin);
  const path = join(dir, pin.file);
  expect((await inspectAssets("draw")).items[0].needs).toContain("missing or unreadable file");
  writeFileSync(path, "drawing");
  const a = await inspectAssets("draw");
  expect(a.ready).toBe(true);
  expect(a.items[0].placements[0]).toMatchObject({
    frames: [0, 30], native: { width: 1152, height: 324 }, uhd: { width: 2304, height: 648 },
  });
  expect(a.items[0].placements[1].aspect).toBe("4:5");
  expect(a.items[0].placements[1].uhd).toBeUndefined();
  writeFileSync(path, "replacement");
  expect(await inspectAssets("draw")).toMatchObject({ ready: false, items: [{ needs: ["file changed"] }] });
});

it("keeps credit notes off the client board and binds the visible brief to review", async () => {
  setup("review", pin);
  const { board } = (await loadBoard("review")).views[0];
  const html = boardPage({ ...board, title: "Flight", panels: board.panels.map((p) => ({ ...p, picture: "Drawn", images: [] })) });
  expect(html).toContain("A copper &lt;wing&gt; at dusk");
  expect(html).not.toContain(pin.rights);
  expect(html).not.toContain(pin.file);
  setup("review", { ...pin, brief: "A feather" });
  expect((await loadBoard("review")).views[0].board.panels[0].rev).not.toBe(board.panels[0].rev);
});

it("rejects unknown targets, URL and traversal inputs, links and zero-byte files", async () => {
  setup("unknown", req, "open.typo");
  expect((await inspectAssets("unknown")).valid).toBe(false);
  for (const file of ["assets/../file", "board/art/demo.svg", "https://example.test/x", "/tmp/file", "lib/.hidden"])
    expect(parseBoard({ version: 1, panels: [], assets: { "open.wing": { ...pin, file } } }).ok).toBe(false);
  const dir = setup("links", pin);
  writeFileSync(join(dir, "assets/empty.svg"), "");
  symlinkSync("empty.svg", join(dir, pin.file));
  expect((await inspectAssets("links")).items[0].needs).toContain("unsafe file");
  symlinkSync("assets", join(dir, "lib"));
  setup("links", { ...pin, file: "lib/empty.svg" });
  expect((await inspectAssets("links")).items[0].needs).toContain("unsafe path");
  setup("links", { ...pin, file: "assets/empty.svg" });
  expect((await inspectAssets("links")).items[0].needs).toContain("empty file");
});
