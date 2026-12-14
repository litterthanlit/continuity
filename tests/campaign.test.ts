import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { campaignFrame, campaignPlans } from "../src/spec/campaign.js";
import { prepareVariant } from "../src/cli/lib/campaign.js";

const read = (file: string) => JSON.parse(readFileSync("projects/tempo/" + file + ".json", "utf8"));
const board = read("storyboard");
const manifest = read("campaign");
const first = manifest.cuts[0];
const [run, mark] = first.shots;
const plan = (shots: unknown[]) => campaignPlans(board, { aspects: ["1:1"], cuts: [{ ...first, shots }] });

it("composes independent timed cuts without carrying the master mix", () => {
  const plans = campaignPlans(board, manifest);
  expect(plans).toHaveLength(12);
  for (const p of plans) {
    expect(p.storyboard.music).toBeUndefined();
    expect(p.storyboard.format.aspect).toBe(p.aspect);
    expect(p.storyboard.scenes).toHaveLength(p.seconds === 6 ? 2 : p.seconds === 15 ? 4 : 7);
  }
  expect(board.music.src).toBe("assets/mix.wav");
  expect(board.scenes[1].duration).toBe(5);
  expect(campaignFrame("9:16").bottom).toBe(1536);
});

it("counts overlaps and discards transitions when the next scene changes", () => {
  const transition = { type: "crossfade", duration: .5 };
  expect(() => plan([{ ...run, transition }, mark])).toThrow(/after overlaps/);
  expect(plan([{ ...run, transition, duration: 3.5 }, mark])).toHaveLength(1);
  const source = read("storyboard");
  source.scenes[1].transition = transition;
  const [cut] = campaignPlans(source, { aspects: ["1:1"], cuts: [{ ...first, shots: [mark, run] }] });
  expect(cut.storyboard.scenes[1].transition).toBeUndefined();
});

it("rejects ambiguous projects, absent shots and invalid review points", () => {
  expect(() => campaignPlans(board, { ...manifest, aspects: ["1:1","1:1"] })).toThrow(/unique/);
  expect(() => campaignPlans(board, { ...manifest, cuts: [first,first] })).toThrow(/unique/);
  expect(() => plan([run, run])).toThrow(/duplicate/);
  expect(() => plan([run, { id: "unknown" }])).toThrow(/Unknown/);
  expect(() => plan([{ ...run, review: [] }, { ...mark, review: [] }])).toThrow(/review point/);
  expect(() => plan([run, { ...mark, review: [{ at: 3, elements: ["line"] }] }])).toThrow(/review time/);
});

it("reuses unchanged evidence, isolates edits and refuses symlinks", () => {
  const root = mkdtempSync(join(tmpdir(), "ct-variants-"));
  const file = (slug: string) => join(root, slug, "brief.md");
  const generate = () => prepareVariant("master", plan([run, mark])[0], root);
  try {
    mkdirSync(join(root, "master"));
    writeFileSync(file("master"), "original");
    const slug = generate();
    mkdirSync(join(root, slug, ".continuity"));
    expect(generate()).toBe(slug);
    writeFileSync(file(slug), "custom");
    expect(generate).toThrow(/was edited/);
    expect(readFileSync(file(slug), "utf8")).toBe("custom");
    writeFileSync(file("master"), "next");
    expect(generate()).not.toBe(slug);
    symlinkSync(file("master"), join(root, "master", "assets"));
    expect(generate).toThrow(/Unsupported/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
