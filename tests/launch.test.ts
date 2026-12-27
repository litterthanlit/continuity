import { describe, expect, it } from "vitest";
import { launchCritique, launchReview } from "../src/cli/lib/launch.js";
import { parseStoryboard } from "../src/spec/storyboard.js";
import { reviewFrames } from "../src/cli/lib/review.js";

const plan = () => ({
  title: "Test",
  format: { aspect: "16:9" },
  scenes: [
    {
      id: "turn",
      intent: "Wind the timer",
      duration: 3,
      transition: { type: "crossfade", duration: 0.4 },
      beats: [
        { id: "open", at: 0, launch: "hook" },
        { id: "twist", at: 2, launch: "action" },
      ],
    },
    {
      id: "clock",
      intent: "First second",
      duration: 5,
      beats: [
        { id: "tick", at: 0.4, launch: "result" },
        { id: "leave", at: 4, launch: "payoff" },
      ],
    },
  ],
});

describe("launch review", () => {
  it("keeps launch annotations through music resolution", () => {
    const raw = plan();
    const first = raw.scenes[0];
    const p = parseStoryboard(
      { ...raw, scenes: [{ ...first, beats: [first.beats[0], { ...first.beats[1], at: { beat: 3 } }] }, raw.scenes[1]] },
      { grid: { bpm: 120, beatsPerBar: 4, beats: [0, 0.5, 1, 1.5], bars: [0], hits: [], span: [0, 7.6] } },
    );
    if (!p.ok) throw new Error(p.issues.join(", "));
    expect(launchReview(p.value).plan?.beats[1]).toMatchObject({ launch: "action", at: 1.5 });
  });

  it("uses film seconds after overlaps and never assigns a taste score", () => {
    const p = parseStoryboard(plan());
    if (!p.ok) throw new Error(p.issues.join(", "));
    const r = launchReview(p.value);
    expect(r.plan?.beats.map((b) => b.at)).toEqual([0, 2, 3, 6.6]);
    expect(r.benchmarks.map((b) => b.split(" ")[0])).toEqual(["Hypher", "Tempo", "Kora"]);
    expect(r.prompts.join(" ")).toContain("26%");
    expect(r).not.toHaveProperty("scores");
    const frames = reviewFrames([], 30, 228, [3], r.plan);
    expect(frames.filter(f => f.label.includes("result")).map(f => f.n)).toEqual([89, 90, 91]);
    expect(frames.find(f => f.n === 90)?.label).toBe("planned result · inspect");
    expect(frames[0].label).toContain("planned hook");
  });

  it("rejects ambiguous, invisible and out-of-order predictions", () => {
    const p = plan();
    p.scenes[0].beats[1].at = 2.9;
    p.scenes[1].beats[0].at = 0;
    expect(parseStoryboard(p)).toMatchObject({ ok: false, issues: [expect.stringContaining("out of order")] });
    p.scenes[1].beats[1].at = 5;
    p.scenes[0].beats[1].launch = "hook";
    expect(parseStoryboard(p)).toMatchObject({
      ok: false,
      issues: [expect.stringContaining("one hook"), expect.stringContaining("one action"), expect.stringContaining("visible")],
    });
  });

  it("holds thin or contradictory critiques", () => {
    const text = "Strongest moment: 00:01.20\nKeep the dial\nLaunch: present\nRecall: click\nIdentity: dial\nPayoff: rest";
    expect(launchCritique(text)).toMatchObject({ ready: false, gaps: ["missing Cut"] });
    expect(launchCritique(text + "\nCut: logo\nLaunch: revise").ready).toBe(false);
  });
});
