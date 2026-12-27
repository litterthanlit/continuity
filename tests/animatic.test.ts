import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseHTML } from "linkedom";
import { afterAll, expect, it, vi } from "vitest";
import type { BoardArtifact } from "../src/cli/lib/board-artifact.js";
import { resolveBoard, type BoardFile } from "../src/spec/board.js";
import { parseStoryboard, sceneTimings, type Storyboard } from "../src/spec/storyboard.js";

const root = mkdtempSync(join(tmpdir(), "ct-animatic-"));
vi.stubEnv("CT_ROOT", root);
const { animaticPlan, draftStoryboard } = await import("../src/cli/lib/animatic-plan.js");
const { animaticPage } = await import("../src/cli/lib/animatic-page.js");
const { poseAt } = await import("../src/cli/lib/animatic-render.js");
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function fixture(storyboard: Storyboard, file?: BoardFile, slug = "test"): BoardArtifact {
  const board = resolveBoard(storyboard, file, { master: "16:9", art: () => undefined });
  return {
    slug,
    id: "test",
    dir: root,
    digest: "b".repeat(64),
    panels: board.panels.map((p) => ({ ...p, images: [], picture: "" })),
    view: { aspect: board.aspect, board, storyboard },
  };
}

function film(fps: number, first = 3, second = 3, transition: unknown = { type: "crossfade", duration: 0.5 }) {
  const parsed = parseStoryboard({
    title: "An <example>",
    format: { fps, aspect: "16:9" },
    scenes: [
      { id: "opening", intent: "<script>alert(1)</script>", duration: first, transition },
      { id: "closing", intent: "Hold the logo", duration: second },
    ],
  });
  if (!parsed.ok) throw Error(parsed.issues.join());
  return parsed.value;
}

it.each([24, 25, 30, 60])("resolves every frame once on the delivery clock at %i fps", (fps) => {
  const plan = animaticPlan(fixture(film(fps)));
  expect(plan.frames).toBe(Math.ceil(5.5 * fps));
  expect(plan.shots.map((s) => [s.from, s.to])).toEqual([
    [0, 3 * fps - 1],
    [Math.ceil(2.5 * fps), plan.frames - 1],
  ]);
  expect(plan.silent).toBe(true);
});

it("keeps the original overlap and marks approximations", () => {
  for (const type of ["morph", "match"]) {
    const input = film(30, 3, 3, { type, pairs: ["badge"] });
    const warnings: string[] = [];
    const draft = draftStoryboard(input, warnings);
    expect(sceneTimings(draft)).toEqual(sceneTimings(input));
    expect(draft.scenes[0].transition?.type).toBe(type === "match" ? "cut" : "crossfade");
    expect(input.scenes[0].transition?.type).toBe(type);
    expect(warnings.join()).toContain(type);
  }
});

it("moves the same layer between poses and holds both endpoints", () => {
  const sb = film(30);
  sb.scenes[0].elements = [{ id: "mark", role: "logo" }];
  sb.scenes[0].text = { mark: "Try it" };
  const artifact = fixture(sb, {
    version: 1,
    panels: [
      {
        id: "move",
        scene: "opening",
        focus: "mark",
        frames: [
          { at: 0.5, place: { mark: [0, 0, 20, 20] } },
          { at: 1.5, place: { mark: [50, 0, 20, 20] } },
        ],
      },
    ],
  });
  const [p] = artifact.panels;
  expect(animaticPlan(artifact).shots[0].poseLabels).toEqual(["Try it", "Try it"]);
  expect(poseAt(p, 0, 30)).toEqual(poseAt(p, 15, 30));
  expect(poseAt(p, 30, 30)[0].transform).toContain("25%");
  expect(poseAt(p, 45, 30)).toEqual(poseAt(p, 70, 30));
  expect(poseAt(p, 44, 30)).toHaveLength(1);
  expect(poseAt(p, 44, 30)[0].opacity).toBe(1);
});

it("follows a curved move through a depth change, then holds without repeating the bend", () => {
  const sb = film(30);
  sb.scenes[0].elements = [{ id: "dot", role: "logo" }, { id: "disc", role: "decor" }];
  const a = fixture(sb, {
    version: 1,
    panels: [{
      id: "cross", scene: "opening",
      frames: [
        { at: 0, focus: "dot", place: { dot: { box: [0, 40, 10, 10], layer: -2 }, disc: [40, 30, 20, 20] } },
        { at: 1, focus: "disc", place: { dot: { box: [80, 40, 10, 10], bend: [3, -15], layer: 2 } } },
        { at: 2, place: {} },
      ],
    }],
  });
  expect(a.view.board.issues).toEqual([]);
  const [p] = a.panels;
  expect(poseAt(p, 15, 30)[0].transform).toBe("translate(43%,-15%) scale(1,1)");
  const [behind, ref] = poseAt(p, 5, 30);
  expect(behind.zIndex).toBeLessThan(ref.zIndex);
  expect(behind.zIndex).toBeGreaterThan(0);
  expect(poseAt(p, 25, 30)[0].zIndex).toBeGreaterThan(ref.zIndex);
  expect(p.poses[2].items.dot.layer).toBe(2);
  expect(p.poses[2].items.dot.bend).toBeUndefined();
  expect(poseAt(p, 45, 30)[1].transform).toBe("translate(0%,0%) scale(1,1)");
  const [shot] = animaticPlan(a).shots;
  expect(shot.poseLabels?.slice(0, 2)).toEqual(["dot", "disc"]);
  p.poses[1].items.dot.bend = undefined;
  expect(animaticPlan(a).shots[0].movement).not.toBe(shot.movement);
});

it("carries a voice window across an edit and flags fixed cues on retime", () => {
  const dir = join(root, "projects", "speech");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "sound.json"),
    JSON.stringify({
      duration: 5.5,
      cues: [
        {
          src: "assets/voice.wav",
          role: "voice",
          at: 1,
          duration: 3,
          caption: "Look closer",
        },
      ],
    }),
  );
  const before = animaticPlan(fixture(film(30), undefined, "speech"));
  const after = animaticPlan(fixture(film(30, 2, 4), undefined, "speech"));
  expect(before.frames).toBe(after.frames);
  expect(after.shots[1].from).toBe(before.shots[1].from - 30);
  for (const shot of after.shots) expect(shot.cues).toContainEqual({ frame: 30, end: 119, label: "voice · Look closer" });
  expect(after.warnings.join()).toContain("span a join");
});

it("keeps resolved musical beats on the delivery clock and warns about omitted media", () => {
  const raw = {
    title: "Beats",
    format: { aspect: "16:9", fps: 30 },
    music: { src: "absent.wav" },
    scenes: [{ id: "reveal", intent: "Show the dial", duration: { beats: 4 }, beats: [{ id: "lock", at: { beat: 2 } }] }],
  };
  const parsed = parseStoryboard(raw, {
    grid: { bpm: 120, beatsPerBar: 4, span: [0, 3], bars: [0, 2], beats: [0, 0.5, 1, 1.5, 2], hits: [] },
  });
  if (!parsed.ok) throw Error(parsed.issues.join());
  const plan = animaticPlan(fixture(parsed.value));
  expect(plan.frames).toBe(60);
  expect(plan.shots[0].beats).toEqual([{ frame: 30, label: "lock" }]);
  expect(plan.shots[0].source).toBe("missing");
  expect(plan.warnings.join()).toContain("Missing guide");
});

it("keeps the notes out of the picture and escapes exported copy", () => {
  const page = animaticPage(animaticPlan(fixture(film(30))));
  const { document } = parseHTML(page);
  expect(document.querySelectorAll("script")).toHaveLength(1);
  expect(document.querySelector("article p")?.textContent).toBe("<script>alert(1)</script>");
  expect(document.querySelector("video")?.getAttribute("src")).toBe("animatic.mp4");
  expect(document.querySelectorAll("button[data-frame]")).toHaveLength(2);
  expect(page).not.toContain(root);
});

it("never substitutes today's movie for a missing or ambiguous snapshot", async () => {
  const { animatic } = await import("../src/cli/commands/animatic.js");
  const snapshot = "c".repeat(64);
  await expect(animatic.run({ _: ["test"], flags: { snapshot } })).rejects.toThrow("No matching intact");
  await expect(animatic.run({ _: ["test"], flags: { snapshot, cut: "15" } })).rejects.toThrow("identifies the cut");
  await expect(animatic.run({ _: ["test"], flags: { snapshot, drawn: true } })).rejects.toThrow("--drawn");
});

it("names every panel that needs a drawing before a drawing-only comparison", () => {
  const a = fixture(film(30));
  expect(() => animaticPlan(a, { drawn: true })).toThrow(/opening.*closing/);
});

it.skipIf(process.env.CT_SLOW !== "1")(
  "renders a silent mixed draft, steps over a dissolve offline and rejects altered evidence",
  async () => {
    const dir = join(root, "projects", "mixed");
    mkdirSync(join(dir, "scenes"), { recursive: true });
    writeFileSync(join(root, "projects", "package.json"), '{"type":"module"}');
    const sb = film(24, 0.75, 0.75, { type: "crossfade", duration: 0.25 });
    sb.scenes[0].text = { word: "Opening" };
    sb.scenes[1].text = { logo: "Provisional" };
    writeFileSync(join(dir, "storyboard.json"), JSON.stringify(sb));
    mkdirSync(join(dir, "board"));
    writeFileSync(
      join(dir, "board", "board.json"),
      JSON.stringify({
        version: 1,
        panels: [
          {
            scene: "opening",
            id: "hook",
            frames: [
              { at: "start", place: { word: [10, 30, 50, 12] } },
              { at: "end", place: { word: [40, 30, 50, 12] } },
            ],
          },
          // Even if a drawing exists, the finished scene must replace it in playback.
          { scene: "closing", id: "signoff", frames: [{ at: "start", place: { logo: [10, 30, 50, 12] } }] },
        ],
      }),
    );
    writeFileSync(
      join(dir, "scenes", "closing.tsx"),
      'export default {view: () => <div style={{background:"red",position:"absolute",inset:0}}>Logo</div>}',
    );
    const exec = promisify(execFile);
    const { stdout } = await exec(process.execPath, ["bin/ct.mjs", "animatic", "mixed", "--json"], {
      env: { ...process.env, CT_ROOT: root },
    });
    const movie = JSON.parse(stdout);
    expect(movie.shots.map((s: { source: string }) => s.source)).toEqual(["planned", "built"]);
    expect(movie.frames).toBe(30);
    // A red frame confirms that the actual scene played rather than the drawn pose.
    const pixelAtSignoff = async (video: string) => (await exec(
      process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg",
      [
        "-threads",
        "1",
        "-v",
        "error",
        "-ss",
        "1",
        "-i",
        video,
        "-frames:v",
        "1",
        "-vf",
        "scale=1:1",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      { encoding: "buffer" },
    )).stdout;
    const pixel = await pixelAtSignoff(movie.video);
    expect(pixel[0]).toBeGreaterThan(220);
    expect(pixel[1]).toBeLessThan(30);
    const { measureAudio } = await import("../src/cli/lib/review.js");
    expect(await measureAudio(movie.video)).toEqual({ present: false });
    expect(readdirSync(join(dir, ".continuity")).sort()).toEqual(["animatics", "boards"]);
    const { serveDir, withBrowser } = await import("../src/cli/lib/browser.js");
    const server = await serveDir(dirname(movie.page));
    try {
      await withBrowser(async (browser) => {
        const p = await browser.newPage();
        await p.goto(server.url);
        await p.click("#next");
        expect(await p.$eval("#counter", (e) => e.textContent)).toBe("f1 / 29");
        await p.click('[data-frame="12"]');
        expect((await p.$$("article.active")).length).toBe(2);
        await p.click("#clean");
        expect(await p.$eval("aside", (e) => getComputedStyle(e).display)).toBe("none");
      });
    } finally {
      await server.close();
    }
    const { readAnimatic, pastAnimatic } = await import("../src/cli/commands/animatic.js");
    const a = fixture(sb, undefined, "mixed");
    expect(readAnimatic(a)).toBeUndefined();
    a.digest = movie.boardDigest;
    expect(readAnimatic(a)?.digest).toBe(movie.digest);
    expect(pastAnimatic("mixed", movie.digest)?.frames).toBe(30);
    expect(readFileSync(movie.manifest, "utf8")).not.toContain(root);
    // A comparison uses the drawn signoff and leaves the timing review untouched.
    const drawn = JSON.parse((await exec(process.execPath, ["bin/ct.mjs", "animatic", "mixed", "--drawn", "--json"], {
      env: { ...process.env, CT_ROOT: root },
    })).stdout);
    expect(drawn).toMatchObject({ boardDigest: movie.boardDigest, study: "drawn", frames: movie.frames });
    expect(drawn.shots.map((s: { source: string }) => s.source)).toEqual(["planned", "planned"]);
    expect((await pixelAtSignoff(drawn.video))[0]).toBeLessThan(160);
    expect(drawn.digest).not.toEqual(movie.digest);
    expect(pastAnimatic("mixed", drawn.digest)?.study).toBe("drawn");
    expect(readAnimatic(a)?.digest).toBe(movie.digest);
    writeFileSync(movie.video, "edited");
    expect(pastAnimatic("mixed", movie.digest)).toBeUndefined();
    expect(() => readAnimatic(a)).toThrow(/evidence changed/);
  },
  180000,
);
