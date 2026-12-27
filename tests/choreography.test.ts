import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { serveDir, withBrowser } from "../src/cli/lib/browser.js";
import { captureFrames } from "../src/cli/lib/frames.js";
import { MotionBuilder } from "../src/motion/dsl.js";
import { compileScene, sampleScene, styleOf } from "../src/motion/evaluate.js";
import { PKG_ROOT } from "../src/paths.js";

function track(m: MotionBuilder) {
  // Exercise the serialized form that the composition actually receives.
  const scene = JSON.parse(JSON.stringify({
    scene: m.scene, start: 0, duration: m.duration, beats: m.beats, tweens: m.tweens, loops: m.loops,
  }));
  const c = compileScene(scene, {}, 60);
  return (time: number, id = "a") => sampleScene(c, time).get(m.id(id))!;
}

describe("group moves", () => {
  it("keeps a closed orbit live, scales and sorts by depth, and seeks in any order", () => {
    const m = new MotionBuilder("s", 5, { go: 1 });
    m.orbit(["a", "b"], { at: "go", center: [50, 20], radius: [800, 300], duration: 2, ease: "linear", depth: .3, stack: 120 });
    expect(m.tweens).toHaveLength(2);
    expect(m.tweens[0].group).toBe(m.tweens[1].group);
    const at = track(m);
    expect(at(0)).toMatchObject({ x: 850, y: 20, scale: 1 });
    const close = at(1.5);
    expect(close.x).toBeCloseTo(50);
    expect(close.y).toBeCloseTo(320);
    expect(close.scale).toBeCloseTo(1.3);
    expect(close.blurX).toBeGreaterThan(0);
    expect(styleOf(close).zIndex).toBe("220");
    expect(styleOf(at(1.5, "b")).zIndex).toBe("20");
    expect(at(4).x).toBeCloseTo(850);
    expect(at(1.5)).toEqual(close);
  });

  it("inherits endpoints, bends away from the chord and hands off to ordinary tweens", () => {
    const m = new MotionBuilder("s", 6, {});
    m.orbit("a", { radius: 100, phase: 90, sweep: -90, duration: 1 })
      .formation([{ target: "a", x: 300, y: 100, scale: 2, bend: [10, -70] }, { target: "b", x: 7, y: 9 }],
        { at: "after:a", duration: 2, ease: "linear", stagger: .2 })
      .tween("a", { x: 420 }, { at: "after:a", duration: 1, ease: "linear" });
    const at = track(m);
    expect(m.endOf("b")).toBeCloseTo(3.2);
    expect(at(1)).toMatchObject({ x: 100, y: 0 });
    expect(at(2)).toMatchObject({ x: 210, y: -20 });
    expect(at(2).scale).toBeCloseTo(Math.sqrt(2));
    expect(at(3)).toMatchObject({ x: 300, y: 100, scale: 2 });
    expect(at(3.5).x).toBe(360);
    expect(at(3.5, "b")).toMatchObject({ x: 7, y: 9 });
  });

  it("rejects invalid groups and never serializes a non-finite trajectory", () => {
    const m = new MotionBuilder("s", 3, {});
    for (const names of [[], ["a", "s.a"], ["other.a"]]) expect(() => m.orbit(names, { radius: 20 })).toThrow();
    for (const options of [{ radius: -1 }, { depth: 1 }, { phase: NaN }, { sweep: Infinity }, { duration: 0 }])
      expect(() => m.orbit("a", { radius: 1, ...options })).toThrow();
    expect(() => m.formation([{ target: "a", x: 3, y: 5, bend: [0, NaN] }])).toThrow();
    expect(m.tweens).toEqual([]);
  });
});

const dirs: string[] = [];
afterAll(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));
async function connected(to: string) {
  const root = join(PKG_ROOT, "build");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "ct-links-"));
  dirs.push(dir);
  const srcDir = join(dir, "source");
  mkdirSync(join(srcDir, "scenes"), { recursive: true });
  writeFileSync(join(srcDir, "storyboard.json"), JSON.stringify({
    title: "Flight", format: { aspect: "16:9" }, scenes: [{ id: "s", intent: "Orbit", duration: 3 }],
  }));
  writeFileSync(join(srcDir, "scenes/s.tsx"), `
    /** @jsxImportSource preact */
    import { Connection, El, scene, Stage } from "continuity";
    export default scene({
      view: () => <Stage>
        <Connection ct="wire" from="hub" to="${to}" start={[1, .5]} bend={.1}/>
        <El ct="hub" style={{position:"absolute",left:800,top:460,width:160,height:160}}/>
        <El ct="star" style={{position:"absolute",left:940,top:520,width:40,height:40}}/>
      </Stage>,
      motion(m) {
        m.orbit("star", {radius: 200, duration: 2, stack: 100, ease: "linear"});
        m.camera({scale:[1, 1.4]}, {duration:2});
      }
    });
  `);
  return buildProject("links", { srcDir, outDir: join(dir, "output") });
}

it("blocks dangling links during build", async () => {
  const b = await connected("missing");
  expect(b.ok).toBe(false);
  expect(b.findings).toContainEqual(expect.objectContaining({ rule: "connection-target", element: "s.wire" }));
});

it.skipIf(process.env.CT_SLOW !== "1")("keeps a hidden shot's shutter filters out of the picture", async () => {
  const root = join(PKG_ROOT, "build");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "ct-hidden-"));
  dirs.push(dir);
  const srcDir = join(dir, "source");
  mkdirSync(join(srcDir, "scenes"), { recursive: true });
  writeFileSync(join(srcDir, "storyboard.json"), JSON.stringify({
    title: "Hidden shutter", format: { aspect: "16:9", fps: 60 },
    scenes: [{ id: "paper", intent: "Clean paper", duration: 1 }, { id: "orbit", intent: "Moving ink", duration: 2 }],
  }));
  writeFileSync(join(srcDir, "scenes/paper.tsx"), `
    /** @jsxImportSource preact */
    import { scene, Stage } from "continuity";
    export default scene({view: () => <Stage grain={false} style={{background:"white"}}/>});
  `);
  writeFileSync(join(srcDir, "scenes/orbit.tsx"), `
    /** @jsxImportSource preact */
    import { scene, Stage, El } from "continuity";
    export default scene({
      view: () => <Stage grain={false} style={{background:"white"}}>
        <El ct="dot" style={{position:"absolute",left:864,top:444,width:192,height:192,background:"black",borderRadius:"50%"}}/>
      </Stage>,
      motion(m) {
        m.orbit("dot", {radius:[680,394],phase:210,sweep:210,depth:.18,stack:110,duration:2,ease:"out"});
      }
    });
  `);
  const b = await buildProject("hidden", { srcDir, outDir: join(dir, "out") });
  expect(b.findings).toEqual([]);
  const shots = await captureFrames("hidden", [0.5, 1.1], join(dir, "shots"), "t", b.dir);
  // Inspect the actual compositor output. Hit testing already calls the next
  // shot invisible even when its SVG Gaussian blur leaks a dark patch.
  const mins = await Promise.all(shots.map(async f => (await sharp(f.file).stats()).channels[0].min));
  expect(mins[0]).toBe(255);
  expect(mins[1]).toBeLessThan(32);
}, 60_000);

it.skipIf(process.env.CT_SLOW !== "1")("keeps both ends attached after camera transforms and reverse seeks", async () => {
  const b = await connected("star");
  expect(b.ok).toBe(true);
  const server = await serveDir(b.dir);
  try {
    await withBrowser(async browser => {
      const page = await browser.newPage();
      await page.goto(server.url);
      const samples = await page.evaluate(async () => {
        await window.__ct!.ready;
        const path = document.querySelector<SVGPathElement>("[data-ct-connection]")!;
        const box = (id: string) => document.querySelector('[data-ct="s.' + id + '"]')!.getBoundingClientRect();
        return [0, .5, 1.2, 1.7, .5].map(t => {
          window.__ct!.seek(t);
          const hub = box("hub"), star = box("star");
          const a = path.getPointAtLength(0).matrixTransform(path.getScreenCTM()!);
          const b = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM()!);
          return {
            d: path.getAttribute("d"),
            error: Math.max(Math.hypot(a.x - hub.right, a.y - hub.y - hub.height / 2),
              Math.hypot(b.x - star.x - star.width / 2, b.y - star.y - star.height / 2)),
          };
        });
      });
      expect(samples[0].d).not.toEqual(samples[1].d);
      expect(samples[1].d).toBe(samples[4].d);
      expect(Math.max(...samples.map(s => s.error))).toBeLessThan(.01);
    });
  } finally {
    await server.close();
  }
});
