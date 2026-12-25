import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseBoard, resolveBoard, paintOrder } from "../src/spec/board.js";
import { parseStoryboard, type Storyboard } from "../src/spec/storyboard.js";

const read = (file: string) => JSON.parse(readFileSync("tests/fixtures/ledgerly/" + file + ".json", "utf8"));
function fixture() {
  const film = parseStoryboard(read("storyboard")),
    board = parseBoard(read("board/board"));
  if (!film.ok || !board.ok) throw Error(JSON.stringify({ film, board }));
  const sb = film.value,
    file = board.value;
  const resolve = (art = (s: string): string | undefined => s) => resolveBoard(sb, file, { master: "16:9", art });
  return { sb, file, resolve };
}
it("a film with no scenes has exact frames", () => {
  const b = fixture().resolve();
  expect(b.issues).toEqual([]);
  expect(b.frames).toBe(420);
  expect(b.panels.map((p) => [p.from, p.to])).toEqual([
    [0, 149],
    [150, 299],
    [300, 419],
  ]);
  expect(b.panels.flatMap((p) => p.poses.map((f) => f.frame))).toEqual([0, 96, 150, 252, 318]);
  expect(b.panels[0].poses[1].items.label.copy).toBe("Runway");
  expect(b.panels[1].poses[1].items.title).toBeUndefined();
});
it.each([
  [1.01, 30, 31],
  [1, 29, 30],
  [3, 74, 90],
])("handles cut at %s", (duration, last, next) => {
  const { sb, file, resolve } = fixture();
  sb.scenes[0].duration = duration;
  if (duration === 3) sb.scenes[0].transition = { type: "crossfade", duration: 0.5 } as Storyboard["scenes"][number]["transition"];
  file.panels[0].frames![1].at = "end";
  const { panels } = resolve();
  expect(panels[0].poses[1].frame).toBe(last);
  expect(panels[1].poses[0].frame).toBe(next);
});
it("splits a scene with no carry between panels", () => {
  const { file, resolve } = fixture();
  file.panels.push({ id: "again", scene: "decision", frames: [{ at: "settle", place: {} }] });
  expect(
    resolve()
      .panels.slice(0, 2)
      .map((p) => p.to),
  ).toEqual([95, 149]);
  expect(resolve().panels[1].poses[0].items).toEqual({});
  for (const at of [0, 4.99, "settl"]) {
    file.panels[3].frames![0].at = at;
    expect(resolve().issues.join()).toContain("again");
  }
});
it("never guesses another shape", () => {
  const { sb, resolve } = fixture();
  sb.format.aspect = "9:16";
  expect(resolve().panels.map((p) => p.status)).toEqual(["drawn", "needs framing", "needs framing"]);
});
it("tracks visible stack, copy and art, excluding notes and timing", () => {
  const { sb, file, resolve } = fixture();
  const rev = () => resolve().panels.map((p) => p.rev);
  const a = rev(),
    panel = file.panels[0];
  panel.question = "Why?";
  sb.scenes[0].duration = 6;
  panel.camera!.why = "Still";
  expect(rev()).toEqual(a);
  const start = panel.frames![0];
  start.place = Object.fromEntries(Object.entries(start.place!).reverse());
  expect(paintOrder(resolve().panels[0].poses[0])[0][0]).toBe("handle");
  expect(rev()[0]).not.toBe(a[0]);
  expect(rev().slice(1)).toEqual(a.slice(1));
  start.sketch = "detail.png";
  expect(resolve((s) => (s === "detail.png" ? undefined : s)).panels[0].rev).toBeNull();
  sb.scenes[2].text.name = "Change";
  expect(rev()[2]).not.toBe(a[2]);
});
it("rejects newer boards, duplicate ids and unknown fields", () => {
  const b = read("board/board");
  for (const change of [{ version: 2 }, { panels: [...b.panels, b.panels[0]] }, { style: "x" }])
    expect(parseBoard({ ...b, ...change }).ok).toBe(false);
});

it("loads all campaign cuts and older films without drawn boards", async () => {
  const { loadBoard } = await import("../src/cli/lib/board.js");
  for (const [slug, count] of [
    ["tempo", 13],
    ["example-launch", 1],
    ["kora", 1],
  ] as const) {
    const { views, findings } = await loadBoard(slug);
    expect(findings).toEqual([]);
    expect(views.length).toBeGreaterThanOrEqual(count);
    expect(views[0].board.panels.map((p) => p.status)).toEqual(
      slug === "tempo" ? ["empty", "empty", "rough"] : views[0].storyboard.scenes.map(() => (slug === "kora" ? "empty" : "rough")),
    );
  }
});
