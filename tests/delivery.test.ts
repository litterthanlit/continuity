import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { render } from "../src/cli/commands/render.js";
import { withCaptureEncoder } from "../src/cli/lib/capture-encoder.js";
import { deliverySize, outputResolution } from "../src/cli/lib/delivery.js";
import { probe } from "../src/cli/lib/ffmpeg.js";
import { PKG_ROOT } from "../src/paths.js";
import { ASPECTS } from "../src/spec/storyboard.js";

it("keeps authored sizes by default and captures 4K in both orientations", () => {
  for (const frame of Object.values(ASPECTS))
    expect(deliverySize(frame, outputResolution())).toEqual({ ...frame, flags: [], suffix: "" });
  expect(deliverySize(ASPECTS["16:9"], "4k")).toEqual({
    width: 3840, height: 2160, flags: ["--resolution", "landscape-4k"], suffix: "-4k",
  });
  expect(deliverySize(ASPECTS["9:16"], "4k")).toEqual({
    width: 2160, height: 3840, flags: ["--resolution", "portrait-4k"], suffix: "-4k",
  });
});

it("refuses unsupported output instead of falling back to an ordinary encode", async () => {
  for (const frame of [ASPECTS["1:1"], ASPECTS["4:5"]]) expect(() => deliverySize(frame, "4k")).toThrow("16:9");
  const cases: Record<string, string>[] = [{ resolution: "uhdd" }, { resolution: "4k", format: "gif" }, { quality: "loooks" }];
  for (const flags of cases) {
    await expect(render.run({ _: ["never-build"], flags })).rejects.toThrow(/resolution|4k|quality/);
  }
});

it("keeps the configured encoder untouched for aligned output widths", async () => {
  for (const width of [1920, 2160, 3840]) {
    expect(await withCaptureEncoder(width, async env => env)).toEqual({});
  }
});

it.skipIf(process.env.CT_SLOW !== "1")("keeps 4K separate and renders the right edge of a native vertical encode", async () => {
  const parent = join(PKG_ROOT, "build");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "ct-uhd-"));
  try {
    const project = join(dir, "projects", "demo");
    mkdirSync(join(project, "scenes"), { recursive: true });
    writeFileSync(join(dir, "continuity.json"), "{}");
    writeFileSync(join(project, "storyboard.json"), JSON.stringify({
      title: "Proof", format: { aspect: "9:16", fps: 24 },
      scenes: [{ id: "mark", duration: .5, intent: "Show the mark" }],
    }));
    writeFileSync(join(project, "scenes/mark.tsx"), `
      import { scene, Stage, El } from "continuity";
      export default scene({view: () => <Stage grain={false} style={{ background: "white" }}><El ct="line" class="absolute inset-0 bg-fg"/></Stage>,
        motion: m => { m.tween("line", { scale: [.5, .8] }, { at: 0, duration: .4, ease: "out" }); }});
    `);
    const out = join(dir, "out/demo");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "latest.mp4"), "keep");
    await promisify(execFile)(process.execPath, [join(PKG_ROOT, "bin/ct.mjs"), "render", "demo", "--workers", "1", "--resolution", "4k"],
      { cwd: dir, env: { ...process.env, CT_ROOT: dir } });
    expect(readFileSync(join(out, "latest.mp4"), "utf8")).toBe("keep");
    expect(await probe(join(out, "latest-4k.mp4"))).toMatchObject({ width: 2160, height: 3840, frames: 12, fps: 24 });
    const it = JSON.parse(readFileSync(join(project, ".continuity/state.json"), "utf8")).iterations.at(-1);
    expect(it.render).toMatchObject({ width: 2160, height: 3840, draft: false });
    expect(existsSync(join(dir, it.render.file))).toBe(true);

    await promisify(execFile)(process.execPath, [join(PKG_ROOT, "bin/ct.mjs"), "render", "demo", "--workers", "1"],
      { cwd: dir, env: { ...process.env, CT_ROOT: dir } });
    const { stdout } = await promisify(execFile)(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-i", join(out, "latest.mp4"), "-vf", "crop=16:2:iw-16:0,extractplanes=y",
      "-frames:v", "1", "-f", "rawvideo", "-",
    ], { encoding: "buffer" });
    expect(stdout.length).toBe(32);
    expect(Math.min(...stdout)).toBeGreaterThan(210);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
