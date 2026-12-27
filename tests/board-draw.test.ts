import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseHTML } from "linkedom";
import { it, expect } from "vitest";
import { buildProject } from "../src/build/build.js";
import { buildDir, stateDir } from "../src/paths.js";
import { parseStoryboard } from "../src/spec/storyboard.js";
import { drawPose, fitText } from "../src/board/draw.js";
import { boardPage } from "../src/cli/lib/board-page.js";

const srcDir = join("tests", "fixtures", "ledgerly");
const parsed = parseStoryboard(JSON.parse(readFileSync(join(srcDir, "storyboard.json"), "utf8")));
if (!parsed.ok) throw Error(parsed.issues.join());
const storyboard = parsed.value;
const draft = { storyboard, scenes: new Map() };
it("a draft needs its own folder", async () => {
  for (const outDir of [undefined, buildDir("ledgerly")])
    await expect(buildProject("ledgerly", { srcDir, draft, outDir })).rejects.toThrow("own output folder");
});
it("only the board and animatic renderers build drafts", () => {
  const callers = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && /buildProject\([^;]+\bdraft\s*:/.test(readFileSync(join("src", file), "utf8")))
    .map((file) => file.replaceAll("\\", "/")).sort();
  expect(callers).toEqual(["cli/lib/animatic-render.tsx", "cli/lib/board-artifact.ts"]);
});
it("a draft keeps missing scenes as errors and leaves normal files and inputs alone", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "ct-board-"));
  const before = structuredClone(storyboard);
  const files = () => [buildDir("ledgerly"), stateDir("ledgerly")].map((d) => (existsSync(d) ? readdirSync(d) : []));
  const initial = files();
  try {
    for (const option of [undefined, draft]) {
      const result = await buildProject("ledgerly", { srcDir, outDir, draft: option, write: false });
      expect(result.findings.filter((f) => f.rule === "scene-missing")).toHaveLength(3);
      if (option) expect(result.hash).toBe("draft");
    }
    const scenes = new Map(
      storyboard.scenes.map((s) => [
        s.id,
        drawPose(
          { at: 0, frame: 0, time: 0, items: { a: { box: [1, 2, 50, 10], copy: "Unique" }, b: { box: [1, 2, 3, 4], draw: "one.svg" } } },
          { width: 1920, height: 1080 },
          () => "data:image/svg+xml;base64,QQ==",
        ),
      ]),
    );
    const b = await buildProject("ledgerly", { srcDir, outDir, draft: { storyboard, scenes } });
    expect(b.ok, JSON.stringify(b.findings)).toBe(true);
    const html = readFileSync(join(outDir, "index.html"), "utf8");
    expect(html.match(/Unique/g)).toHaveLength(3);
    expect(html).toContain("data:image/svg+xml");
    expect(files()).toEqual(initial);
    expect(storyboard).toEqual(before);
  } finally {
    rmSync(outDir, { recursive: true });
  }
});
it("fits between one and four lines", () => {
  for (const copy of ["", "word", "a".repeat(60)]) {
    const { size, lines } = fitText(copy, 30, 200);
    expect(Number.isFinite(size)).toBe(true);
    expect(lines).toBeGreaterThanOrEqual(1);
    expect(lines).toBeLessThanOrEqual(4);
  }
});
it("escapes copy and explains moves offline", () => {
  const pose = (x: number) => ({
    frame: x,
    time: x / 30,
    at: x,
    items: { handle: { copy: "<script>", box: [x, 1, 10, 10] as [number, number, number, number] } },
  });
  const html = boardPage({
    title: "<script>",
    aspect: "16:9",
    fps: 30,
    frames: 150,
    panels: [
      {
        id: "first",
        scene: "hook",
        from: 0,
        to: 149,
        shot: 1,
        poses: [pose(0), pose(10), { ...pose(20), focus: "handle", items: {
          handle: { ...pose(20).items.handle, bend: [0, -6], layer: 4 },
        } }],
        status: "drawn",
        rev: null,
        sound: [],
        question: "<script>",
        picture: "Drawn",
        images: ["frames/a.png", "frames/b.png", "frames/c.png"],
      },
    ],
  });
  const { document } = parseHTML(html);
  expect(document.querySelectorAll("article script")).toHaveLength(0);
  expect(document.querySelector("article")?.textContent).toContain("handle moves right");
  expect(document.querySelector("article")?.textContent).toContain("Focus on handle");
  expect(document.querySelector("article")?.textContent).toContain("handle comes forward");
  expect(document.querySelector("article")?.textContent).toContain("handle curves right");
  expect(html).toContain("Q384 -64.8 480 64.8");
  expect(html).not.toContain("http");
  expect(html).not.toContain(process.cwd());
});
