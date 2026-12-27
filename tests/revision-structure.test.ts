import { describe, expect, it } from "vitest";
import { buildProject, type BuildResult } from "../src/build/build.js";
import { structuralCheck } from "../src/cli/lib/revision-structure.js";

const copy = { kind: "copy", scene: "shot", before: 0, after: 0, count: 90 } as const;
const timing = { ...copy, kind: "timing" } as const;

function fixture() {
  const elements = ["title", "label", "number", "end"].map((key, i) => {
    const text = ["Run it", "Today", "0", ""][i];
    return { id: "shot." + key, scene: "shot", text, ownText: text };
  });
  const scene = {
    scene: "shot", start: 0, duration: 3, beats: { land: 1 },
    tweens: [
      { target: "shot.title", kind: "enter", start: 0, duration: 0.3, props: { x: [20, 0] },
        split: "words", stagger: { from: "start", each: 0.1 } },
      { target: "shot.number", kind: "emphasis", start: 1, duration: 1, props: { counter: [0, 10] }, counter: { decimals: 0 } },
      { target: "shot.end", kind: "emphasis", start: 0, duration: 2, props: { typed: [0, 20] }, tape: ["First", "Then", "Done"] },
      { target: "shot.scene", kind: "transition", start: 2.8, duration: 0.2, props: { scale: [1, 2] },
        measure: { kind: "portal", at: 2.8 } },
    ],
    loops: [{ target: "shot.label", prop: "opacity", start: 0, end: 2, phase: 0, period: 0.5, amplitude: 0.1 }],
  };
  return {
    storyboard: { scenes: [{ id: "shot", text: { title: "Run it", phrase: "Done" } }] },
    timeline: { fps: 30, scenes: [scene] }, elements, partsEstimate: { "shot.title": { words: 2 } },
    unboundCopy: [{ scene: "shot", text: "Subtitle" }], footage: [{ scene: "shot", first: 0, count: 90 }],
  } as unknown as BuildResult;
}

describe("whole-scene copy", () => {
  it("accepts a built scene with several storyboard phrases sharing a retype target", async () => {
    const build = await buildProject("_launch", { write: false });
    expect(build.ok).toBe(true);
    expect(structuralCheck({ ...copy, scene: "value" }, build, build).ok).toBe(true);
  });

  it("ignores motion timing, empty decorative elements and unrelated scenes", () => {
    const after = fixture();
    after.timeline!.scenes[0].start = 1;
    after.timeline!.scenes[0].tweens[2].duration = 1;
    after.elements.push({ ...after.elements[3], id: "shot.decoration" });
    after.elements.push({ ...after.elements[0], scene: "another", id: "another.title" });
    after.unboundCopy!.push({ scene: "another", text: "new" });
    expect(structuralCheck({ ...copy, after: 30 }, fixture(), after).ok).toBe(true);
  });

  it("rejects missing bindings even when the builds agree", () => {
    const missing = fixture();
    missing.elements.shift();
    expect(structuralCheck(copy, missing, missing).ok).toBe(false);
    const noScene = fixture();
    noScene.timeline!.scenes.length = 0;
    for (const range of [copy, timing]) expect(structuralCheck(range, noScene, noScene).ok).toBe(false);
  });

  it("protects declarations, all visible labels and dynamic values without exposing private text", () => {
    const changes: ((b: BuildResult) => void)[] = [
      b => { b.storyboard!.scenes[0].text.title = "Private"; },
      b => { b.elements[0].text = "Private"; },
      b => { b.elements[1].ownText = "Private"; },
      b => b.elements.push({ ...b.elements[1], id: "shot.extra", text: "Private" }),
      b => { b.unboundCopy![0].text = "Private"; },
      b => { b.timeline!.scenes[0].tweens[1].props.counter![0] = 3; },
      b => { b.timeline!.scenes[0].tweens[1].props.counter![1] = 100; },
      b => { b.timeline!.scenes[0].tweens[1].counter!.suffix = "%"; },
      b => { b.timeline!.scenes[0].tweens[2].tape![1] = "Private"; },
      b => { b.timeline!.scenes[0].tweens[2].props.typed![1] = 5; },
    ];
    for (const change of changes) {
      const after = fixture();
      change(after);
      const check = structuralCheck(copy, fixture(), after);
      expect(check.ok, String(change)).toBe(false);
      expect(check.detail).not.toContain("Private");
    }
  });
});

describe("whole-scene timing", () => {
  it("allows visual changes on the same schedule", () => {
    const after = fixture();
    after.timeline!.scenes[0].tweens[0].props.x = [100, 0];
    after.timeline!.scenes[0].loops[0].amplitude = 0.2;
    expect(structuralCheck(timing, fixture(), after).ok).toBe(true);
    expect(() => structuralCheck({ ...timing, kind: "picture" }, fixture(), after)).toThrow(/playback/);
  });

  it("checks placement, split parts, motion channels, generated joins, loops and footage", () => {
    const changes: ((b: BuildResult) => void)[] = [
      b => { b.timeline!.scenes[0].start++; },
      b => { b.timeline!.scenes[0].duration++; },
      b => { b.timeline!.scenes[0].beats.land++; },
      b => { b.partsEstimate["shot.title"].words = 3; },
      b => { b.timeline!.scenes[0].tweens[0].stagger!.from = "end"; },
      b => { b.timeline!.scenes[0].tweens[0].props = { y: [20, 0] }; },
      b => { b.timeline!.scenes[0].tweens[3].duration = 0.1; },
      b => {
        const measure = b.timeline!.scenes[0].tweens[3].measure;
        if (measure?.kind === "portal") measure.at = 2.7;
      },
      b => { b.timeline!.scenes[0].loops[0].prop = "x"; },
      b => { b.timeline!.scenes[0].loops[0].period = 1; },
      b => { b.footage![0].count--; },
    ];
    for (const change of changes) {
      const after = fixture();
      change(after);
      expect(structuralCheck(timing, fixture(), after).ok, String(change)).toBe(false);
    }
  });
});
