import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseHTML } from "linkedom";
import { afterAll, expect, it, vi } from "vitest";

const root = mkdtempSync(join(tmpdir(), "ct-compare-"));
vi.stubEnv("CT_ROOT", root);
const { checkTimeline, playerHtml } = await import("../src/cli/lib/board-comparison.js");
const { boardCompare, compareBoard } = await import("../src/cli/commands/board-compare.js");
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const format = { aspect: "9:16" as const, fps: 24, frames: 24 };
const info = { codec: "h264", width: 1080, height: 1920, duration: 1, frames: 24, fps: 24, size: 100 };

it("requires an exact drawn study instead of the current timing pointer or an arbitrary path", async () => {
  await expect(boardCompare.run({ _: ["pocket"], flags: {} })).rejects.toThrow("--animatic");
  await expect(boardCompare.run({ _: ["pocket"], flags: { animatic: "a".repeat(64), format: "gif" } })).rejects.toThrow(
    "--format",
  );
  for (const id of ["latest", "../pocket.mp4", "b".repeat(64)])
    await expect(compareBoard("pocket", id)).rejects.toThrow(/digest/);
});

it.each([{ width: 1082 }, { height: 1080 }, { duration: 1.1 }, { fps: 30 }, { frames: 23 }, { frames: 0 }])(
  "rejects mismatched evidence %o",
  (patch) => {
    expect(() => checkTimeline(format, { ...info, ...patch })).toThrow("same aspect");
  },
);

it("matches native and UHD inputs to one delivery shape and verifies the stacked output", () => {
  for (const [aspect, width, height] of [
    ["9:16", 576, 1024],
    ["4:5", 576, 720],
    ["16:9", 1024, 576],
    ["1:1", 576, 576],
  ] as const) {
    checkTimeline({ ...format, aspect }, { ...info, width, height });
    checkTimeline({ ...format, aspect }, { ...info, width, height: 2 * height }, 2);
  }
  checkTimeline(format, { ...info, width: 2160, height: 3840 });
});

it("keeps all data inside a single script, including text containing closing tags or substitution tokens", () => {
  const page = playerHtml("TU9WSUU=", {
    ...format,
    width: 576,
    height: 1024,
    slug: "demo",
    draft: true,
    audio: false,
    chapters: [{ id: "こんにちは</script><img src=x>@@VIDEO@@", image: "YWJj", from: 0, to: 23 }],
  });
  const doc = parseHTML(page).document;
  expect(doc.querySelectorAll("script")).toHaveLength(1);
  expect(doc.querySelectorAll("img")).toHaveLength(0);
  expect(doc.querySelector("script")?.textContent).toContain("こんにちは\\u003c/script>");
  expect(doc.querySelector("script")?.textContent).toContain("@@VIDEO@@");
  expect(doc.querySelector("video")?.getAttribute("src")).toBe("data:video/mp4;base64,TU9WSUU=");
  expect(doc.querySelector("meta[http-equiv]")?.getAttribute("content")).toContain("default-src 'none'");
});

it.runIf(process.env.CT_SLOW === "1")(
  "pairs a silent portrait draft with two drawings offline and refuses stale inputs",
  async () => {
    const exec = promisify(execFile);
    async function ct(...args: string[]) {
      try {
        return JSON.parse(
          (await exec(process.execPath, ["bin/ct.mjs", ...args, "--json"], { env: { ...process.env, CT_ROOT: root } })).stdout,
        );
      } catch (error) {
        throw new Error((error as { stdout: string }).stdout || String(error), { cause: error });
      }
    }
    const dir = join(root, "projects", "pocket");
    mkdirSync(join(dir, "board"), { recursive: true });
    const privateText = "Never-include-this-brief";
    writeFileSync(
      join(dir, "storyboard.json"),
      JSON.stringify({
        title: privateText,
        format: { fps: 24, aspect: "9:16" },
        scenes: [{ id: "intro", duration: 1, intent: privateText, text: { word: "Morning" } }],
      }),
    );
    const art = join(dir, "board", "board.json");
    writeFileSync(
      art,
      JSON.stringify({
        version: 1,
        panels: [
          { id: "first", scene: "intro", frames: [{ at: "start", place: { word: [10, 30, 50, 12] } }] },
          { id: "second", scene: "intro", frames: [{ at: 0.5, place: { word: [20, 70, 50, 12] } }] },
        ],
      }),
    );
    const movie = await ct("animatic", "pocket", "--drawn");
    const regular = await ct("animatic", "pocket");
    await expect(compareBoard("pocket", regular.digest)).rejects.toThrow("drawn");
    await expect(compareBoard("pocket", movie.digest)).rejects.toThrow("ct check");
    const { currentIteration, recordCheck, updateIteration, statePath } = await import("../src/cli/lib/store.js");
    const { digest, editorialHash } = await import("../src/cli/lib/review.js");
    const { ffmpeg } = await import("../src/cli/lib/ffmpeg.js");
    // A synthetic draft in the temporary fixture changes colour precisely at frame 12.
    const it = currentIteration("pocket");
    const file = join(it.dir, "render-draft.mp4");
    const r = await ffmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=red:s=288x512:r=24:d=1,drawbox=color=blue:t=fill:enable='gte(n,12)'",
      "-threads",
      "1",
      "-c:v",
      "libx264",
      "-metadata",
      "title=" + privateText,
      "-metadata:s:v:0",
      "handler_name=" + privateText,
      file,
    ]);
    expect(r.code, r.stderr).toBe(0);
    recordCheck("pocket", it.record.hash, []);
    const hash = digest(file);
    updateIteration("pocket", it.n, { render: { file, draft: true, at: "fixture", digest: hash }, note: privateText });
    const meta = join(it.dir, "review.json");
    writeFileSync(
      meta,
      JSON.stringify({ hash: it.record.hash, editorial: editorialHash("pocket"), video: "render-draft.mp4", digest: hash }),
    );
    const state = digest(statePath("pocket"));
    for (const codec of ["mp4", "webm"]) {
      const exportPage = await ct(
        "board-compare",
        "pocket",
        "--animatic",
        movie.digest,
        ...(codec === "webm" ? ["--format", codec] : []),
      );
      expect(exportPage).toMatchObject({
        ok: true,
        draft: true,
        format: codec,
        animatic: movie.digest,
        boardDigest: movie.boardDigest,
        renderDigest: hash,
        ...format,
      });
      expect(readdirSync(dirname(exportPage.page))).toEqual(["index.html"]);
      const html = readFileSync(exportPage.page, "utf8");
      expect(html).not.toContain(privateText);
      expect(html).not.toContain(root);
      const [, mime, encoded] = /data:video\/(mp4|webm);base64,([^"]+)/.exec(html)!;
      expect(mime).toBe(codec);
      const data = Buffer.from(encoded, "base64");
      expect(data.includes(privateText)).toBe(false);
      // Verify every film frame in BOTH exports, including when headless Chrome lacks H.264.
      const embedded = join(root, "preview." + codec);
      writeFileSync(embedded, data);
      const { stdout } = await exec(
        process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg",
        ["-v", "error", "-threads", "1", "-i", embedded, "-vf", "crop=2:2:20:20", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
        { encoding: "buffer" },
      );
      expect(stdout.length).toBe(24 * 12);
      for (let frame = 0; frame < 24; frame++) expect(stdout[12 * frame + (frame < 12 ? 0 : 2)]).toBeGreaterThan(220);
      expect(digest(statePath("pocket"))).toBe(state);
      const { withBrowser } = await import("../src/cli/lib/browser.js");
      await withBrowser(async (browser) => {
        const p = await browser.newPage();
        await p.setOfflineMode(true);
        await p.setViewport({ width: 320, height: 750 });
        await p.setContent(html);
        if (codec === "mp4" && !(await p.$eval("video", (v) => v.canPlayType('video/mp4; codecs="avc1.42E01E"')))) {
          await p.waitForSelector("#failure", { visible: true });
          expect(await p.$eval("video", (v) => v.error?.code)).toBe(4);
          return;
        }
        const ready = () =>
          p.waitForFunction(() => {
            const v = document.querySelector("video")!;
            return !v.seeking && v.readyState >= 2;
          });
        const rgb = () =>
          p.$eval("canvas.film", (c) => [...(c as HTMLCanvasElement).getContext("2d")!.getImageData(20, 20, 1, 1).data]);
        await ready();
        expect((await rgb())[0]).toBeGreaterThan(220);
        expect(await p.$eval("#audio", (el) => (el as HTMLElement).hidden)).toBe(true);
        expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await p.click("#shots button:nth-child(2)");
        await ready();
        expect(await p.$eval("#frame", (el) => el.textContent)).toBe("0012");
        expect((await rgb())[2]).toBeGreaterThan(220);
        await p.keyboard.press("ArrowLeft");
        await ready();
        expect((await rgb())[0]).toBeGreaterThan(220);
        await p.click('[data-view="drawn"]');
        expect(await p.$eval("body", (b) => b.dataset.mode)).toBe("drawn");
      });
    }
    renameSync(file, file + ".bak");
    symlinkSync(file + ".bak", file);
    await expect(compareBoard("pocket", movie.digest)).rejects.toThrow("regular");
    renameSync(file + ".bak", file);
    writeFileSync(file, "changed");
    await expect(compareBoard("pocket", movie.digest)).rejects.toThrow("film or brief changed");
    writeFileSync(art, "{}");
    await expect(compareBoard("pocket", movie.digest)).rejects.toThrow("board has changed");
    expect(readdirSync(it.dir).filter((f) => f.startsWith("board-compare-"))).toHaveLength(2);
  },
  150_000,
);
