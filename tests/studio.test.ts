import { describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { lintTimeline } from "../src/lint/timeline.js";
import { compileScene, sampleScene } from "../src/motion/evaluate.js";
import { comparePilots } from "../src/cli/lib/contrast.js";

describe("authored direction comparisons", () => {
  it("flags matching frames, superficial changes and copy drift separately", () => {
    const a = { copy: ["Tempo"], typography: ["Geist"], motion: "rise", positions: [[0.1, 0.2]] };
    expect(comparePilots(a, a, true).warnings[0]).toMatch(/match/);
    const b = { ...a, typography: ["Fredoka"], positions: [[0.12, 0.2]] };
    expect(comparePilots(a, b, false)).toMatchObject({ typography: true, layout: false, warnings: [expect.stringContaining("framing")] });
    expect(comparePilots(a, { ...b, copy: ["Other"], motion: "pop", positions: [[0.6, 0.4]] }, false))
      .toMatchObject({ sameCopy: false, layout: true, motion: true, warnings: [expect.stringContaining("copy differs")] });
  });
});

it("keeps Tempo's dial, display and holds synchronized across the two cuts", async () => {
  const b = await buildProject("tempo", { write: false });
  expect(b.ok).toBe(true);
  expect(lintTimeline(b).filter(f => f.severity !== "info")).toEqual([]);
  const { scenes, fps } = b.timeline!;
  const dial = compileScene(scenes[0], b.partsEstimate, fps);
  for (let i = 0; i <= 25; i++) {
    const angle = sampleScene(dial, (6 + i * 2) / fps).get("set.index")!.rotate!;
    expect(angle).toBeCloseTo(i * 6, 2);
  }
  for (const scene of scenes.slice(1)) {
    const clip = compileScene(scene, b.partsEstimate, fps);
    for (let frame = 0; frame < scene.duration * fps; frame++) {
      const values = sampleScene(clip, frame / fps);
      const lit = [...values].filter(([id, v]) => id.startsWith(scene.scene + ".read") && v.opacity! > 0.5);
      expect(lit.map(([id]) => id)).toEqual([scene.scene + ".read" + Math.floor(frame / fps)]);
    }
  }
  // An unrelated static placement cannot stand in for the opening move.
  scenes[0].tweens = scenes[0].tweens.filter(t => t.target === "set.index");
  scenes[0].tweens[0].props.rotate = [150, 150];
  expect(lintTimeline(b).some(f => f.rule === "slow-open")).toBe(true);
});
