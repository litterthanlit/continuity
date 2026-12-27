import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { serveDir, withBrowser } from "../src/cli/lib/browser.js";
import { ffmpeg } from "../src/cli/lib/ffmpeg.js";
import { captureFrames } from "../src/cli/lib/frames.js";
import { fieldTimes } from "../src/cli/lib/times.js";
import { fieldContrast } from "../src/cli/lib/field-contrast.js";
import { PKG_ROOT } from "../src/paths.js";

const fixtures: string[] = [];
afterAll(() => fixtures.forEach(dir => rmSync(dir, { recursive: true, force: true })));
function fixture(attrs: string, file = "assets/clip.mp4", duration = 1, caption = "") {
  mkdirSync(join(PKG_ROOT, "build"), { recursive: true });
  const dir = mkdtempSync(join(PKG_ROOT, "build", "ct-media-"));
  fixtures.push(dir);
  const srcDir = join(dir, "source"), outDir = join(dir, "out");
  mkdirSync(join(srcDir, "scenes"), { recursive: true });
  mkdirSync(join(srcDir, "assets"));
  writeFileSync(join(srcDir, "storyboard.json"), JSON.stringify({
    title: "Test trim", format: { aspect: "16:9", fps: 60 },
    scenes: [{ id: "lead", duration: 1, intent: "Lead" }, { id: "clip", duration, intent: "Footage" }],
  }));
  writeFileSync(join(srcDir, "scenes/lead.tsx"), `
    /** @jsxImportSource preact */
    import { scene, Stage } from "continuity";
    export default scene({view: () => <Stage/>});
  `);
  writeFileSync(join(srcDir, "scenes/clip.tsx"), `
    /** @jsxImportSource preact */
    import { scene, Stage, Footage } from "continuity";
    export default scene({view: () => <Stage grain={false}>
      <Footage ct="window" src="${file}" ${attrs}/>
      ${caption}
    </Stage>});
  `);
  return { srcDir, outDir, media: join(srcDir, file), build: () => buildProject("clip", { srcDir, outDir }) };
}

it("blocks unsafe paths, absent or linked media, and impossible clip windows before capture", async () => {
  for (const [attrs, file] of [
    ["", "../outside.mp4"], ["", "https://example.com/v.mp4"], ["", "assets/missing.mp4"],
    ["rate={0}"], ["at={.9} duration={.2}"], ["offset={-1}"], ["duration={NaN}"],
  ]) {
    const b = await fixture(attrs, file).build();
    expect(b.ok).toBe(false);
    expect(b.findings.some(f => f.rule === "view" || f.rule === "footage")).toBe(true);
  }
  const linked = fixture("");
  symlinkSync(join(linked.srcDir, "storyboard.json"), linked.media);
  expect((await linked.build()).findings.some(f => f.rule === "footage" && f.message.includes("linked"))).toBe(true);
});

describe.skipIf(process.env.CT_SLOW !== "1")("footage decode and capture", () => {
  async function generate(file: string, source: string, codec: string[] = []) {
    const r = await ffmpeg(["-v", "error", "-f", "lavfi", "-i", source, ...codec, file]);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
  }

  it("detects landed white text that loses contrast halfway through a plate", async () => {
    const f = fixture("", "assets/clip.mp4", 2,
      '<div style={{position:"absolute",top:420,left:500,fontSize:100,color:"white"}}>Wave back.</div>');
    await generate(f.media, "color=black:s=128x72:r=30:d=2,drawbox=color=white:t=fill:enable='gte(n,30)'");
    const b = await f.build();
    expect(b.findings).toEqual([]);
    expect(b.footage).toEqual([{ scene: "clip", first: 60, count: 120 }]);
    expect(fieldTimes(b)).toEqual([1.25, 1.75, 2.25, 2.75]);
    const server = await serveDir(b.dir);
    try {
      await withBrowser(async browser => {
        const page = await browser.newPage();
        await page.setViewport({ width: 1920, height: 1080 });
        await page.goto(server.url);
        await page.evaluate(() => window.__ct!.ready);
        const failures = await fieldContrast(page, b, fieldTimes(b));
        expect(failures).toMatchObject([{
          scene: "clip", severity: "error", rule: "contrast_aa_failure",
          data: { pass: "footage", failedAt: [2.25, 2.75] },
        }]);
        await page.close();
      });
    } finally { await server.close(); }
  }, 45_000);

  it("holds every 30 fps frame for exactly two ticks at 60 fps", async () => {
    const f = fixture("");
    await generate(f.media, "testsrc2=s=160x90:r=30:d=1");
    const b = await f.build();
    expect(b.findings).toEqual([]);
    const frame = (i: number) => readFileSync(join(b.dir, "ct-frames/0", i + ".jpg"));
    for (let i = 0; i < 60; i += 2) {
      expect(frame(i).equals(frame(i + 1)), String(i)).toBe(true);
      if (i) expect(frame(i).equals(frame(i - 1)), String(i)).toBe(false);
    }
  });

  it("rejects a short track and a false alpha declaration", async () => {
    for (const attrs of ["offset={.5}", "alpha"]) {
      const f = fixture(attrs);
      await generate(f.media, "color=red:s=64x64:r=30:d=1");
      expect((await f.build()).findings).toContainEqual(expect.objectContaining({ rule: "footage" }));
    }
  });

  it("preserves transparency when decoding alpha footage", async () => {
    const f = fixture("alpha", "assets/glass.mov");
    await generate(f.media, "color=blue@0.5:s=64x64:r=30:d=1,format=argb", ["-c:v", "qtrle"]);
    const b = await f.build();
    expect(b.findings).toEqual([]);
    const image = await sharp(join(b.dir, "ct-frames/0/0.png")).raw().toBuffer();
    expect(image[3]).toBeGreaterThan(120);
    expect(image[3]).toBeLessThan(132);
  });

  it("trims and retimes at a nonzero scene start in both browser hosts, with no trailing frame", async () => {
    const f = fixture("offset={.5} at={.25} duration={.5} rate={2}");
    await generate(f.media, "color=black:s=64x64:r=30:d=1.5,drawbox=color=red:t=fill:enable='between(n,15,29)',drawbox=color=blue:t=fill:enable='gte(n,30)'");
    const b = await f.build();
    expect(b.findings).toEqual([]);
    const times = [1.2, 1.25, 1.5, 1.75];
    const expected = ["off", "red", "blue", "off"];
    const server = await serveDir(b.dir);
    try {
      await withBrowser(async browser => {
        const page = await browser.newPage();
        await page.goto(server.url);
        const result = await page.evaluate(async samples => {
          await window.__ct!.ready;
          const img = document.querySelector<HTMLImageElement>("[data-ct-strip]")!;
          const pixels = document.createElement("canvas").getContext("2d")!;
          const colors = [];
          for (const t of samples) {
            await window.__ct!.seek(t);
            pixels.drawImage(img, 0, 0);
            const [r, , b] = pixels.getImageData(1, 1, 1, 1).data;
            colors.push(img.style.display === "none" ? "off" : r > 200 ? "red" : b > 200 ? "blue" : "black");
          }
          return colors;
        }, [...times, 1.5, 1.25]);
        expect(result).toEqual([...expected, "blue", "red"]);
      });
    } finally { await server.close(); }
    const snaps = await captureFrames("clip", times, join(f.srcDir, "shots"), "f", b.dir);
    const colors = await Promise.all(snaps.map(async ({ file }) => {
      const [r, , b] = await sharp(file).resize(1, 1).raw().toBuffer();
      return r > 200 ? "red" : b > 200 ? "blue" : "off";
    }));
    expect(colors).toEqual(expected);
  });
});
