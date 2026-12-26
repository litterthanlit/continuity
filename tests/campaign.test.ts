import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceHash } from "../src/build/hash.js";
import { prepareVariant } from "../src/cli/lib/campaign.js";
import { digest, editorialHash, validReview } from "../src/cli/lib/review.js";
import { campaignFrame, campaignPlans } from "../src/spec/campaign.js";

const read = (file: string) => JSON.parse(readFileSync("projects/tempo/" + file + ".json", "utf8"));
const board = read("storyboard");
const manifest = read("campaign");
const first = manifest.cuts[0];
const silentFirst = { seconds: first.seconds, intent: first.intent, shots: first.shots };
const [run, mark] = first.shots;
const plan = (shots: unknown[]) => campaignPlans(board, { aspects: ["1:1"], cuts: [{ ...silentFirst, shots }] });

it("preserves silent defaults without carrying master music or bpm", () => {
  const silentManifest = {
    ...manifest,
    cuts: manifest.cuts.map(({ seconds, intent, shots }: typeof first) => ({ seconds, intent, shots })),
  };
  const plans = campaignPlans({ ...board, bpm: 120 }, silentManifest);
  expect(plans).toHaveLength(12);
  for (const p of plans) {
    expect(p.storyboard.music).toBeUndefined();
    expect(p.storyboard.bpm).toBeUndefined();
    expect(p.sound).toBeUndefined();
    expect(p.storyboard.format.aspect).toBe(p.aspect);
    expect(p.storyboard.scenes).toHaveLength(p.seconds === 6 ? 2 : p.seconds === 15 ? 4 : 7);
  }
  expect(board.music.src).toBe("assets/mix.wav");
  expect(board.scenes[1].duration).toBe(5);
  expect(campaignFrame("9:16").bottom).toBe(1536);
});

it("carries opt-in per-cut sound sources on Tempo without leaking master mix", () => {
  const plans = campaignPlans(board, manifest);
  expect(plans).toHaveLength(12);
  for (const p of plans) {
    expect(p.storyboard.music?.src).toBe(`assets/campaign/mix-${p.seconds}s.wav`);
    expect(p.storyboard.music?.src).not.toBe(board.music.src);
    expect(p.storyboard.bpm).toBeUndefined();
    expect(p.sound).toBe(`sound-${p.seconds}s.json`);
  }
});

it("counts overlaps and discards transitions when the next scene changes", () => {
  const transition = { type: "crossfade", duration: .5 };
  expect(() => plan([{ ...run, transition }, mark])).toThrow(/after overlaps/);
  expect(plan([{ ...run, transition, duration: 3.5 }, mark])).toHaveLength(1);
  const source = read("storyboard");
  source.scenes[1].transition = transition;
  const [cut] = campaignPlans(source, { aspects: ["1:1"], cuts: [{ ...silentFirst, shots: [mark, run] }] });
  expect(cut.storyboard.scenes[1].transition).toBeUndefined();
});

it("rejects ambiguous projects, absent shots, invalid sound paths and invalid review points", () => {
  expect(() => campaignPlans(board, { ...manifest, aspects: ["1:1","1:1"] })).toThrow(/unique/);
  expect(() => campaignPlans(board, { ...manifest, cuts: [first,first] })).toThrow(/unique/);
  expect(() => plan([run, run])).toThrow(/duplicate/);
  expect(() => plan([run, { id: "unknown" }])).toThrow(/Unknown/);
  expect(() => plan([{ ...run, review: [] }, { ...mark, review: [] }])).toThrow(/review point/);
  expect(() => plan([run, { ...mark, review: [{ at: 3, elements: ["line"] }] }])).toThrow(/review time/);
  expect(() => campaignPlans(board, { aspects: ["1:1"], cuts: [{ ...silentFirst, sound: "../outside.json" }] })).toThrow();
  expect(() => campaignPlans(board, { aspects: ["1:1"], cuts: [{ ...silentFirst, sound: "sound.txt" }] })).toThrow();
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

it("isolates per-cut sound assets and invalidates only affected review evidence on sound changes", () => {
  const root = mkdtempSync(join(tmpdir(), "ct-campaign-sound-"));
  const master = join(root, "master");
  const sheet = (dur: number, stem: string, gainDb = 0) => JSON.stringify({
    duration: dur,
    targetLufs: -16,
    cues: [{ role: "effect", src: stem, at: 0, duration: dur, gainDb }],
  });
  const stampReview = (slug: string) => {
    const dir = join(root, slug);
    const iterDir = join(dir, ".continuity", "iterations", "001");
    mkdirSync(iterDir, { recursive: true });
    const video = join(iterDir, "render.mp4");
    writeFileSync(video, "fake-mp4-bytes");
    const hash = sourceHash(slug, dir).combined;
    writeFileSync(join(iterDir, "review.json"), JSON.stringify({
      hash,
      editorial: editorialHash(slug),
      video: "render.mp4",
      digest: digest(video),
      audio: { present: true, lufs: "-16.0", truePeakDb: "-1.5" },
    }));
    return { iterDir, hash };
  };

  try {
    mkdirSync(join(master, "assets", "campaign"), { recursive: true });
    writeFileSync(join(master, "brief.md"), "Tempo brief");
    writeFileSync(join(master, "assets", "body.png"), "plate-v1");
    writeFileSync(join(master, "assets", "mix.wav"), "master-mix-v1");
    writeFileSync(join(master, "assets", "campaign", "mix-6s.wav"), "mix-6s-v1");
    writeFileSync(join(master, "assets", "campaign", "mix-6s.vtt"), "WEBVTT\n\n");
    writeFileSync(join(master, "assets", "campaign", "ticks-6s.wav"), "ticks-6s-v1");
    writeFileSync(join(master, "assets", "campaign", "mix-15s.wav"), "mix-15s-v1");
    writeFileSync(join(master, "assets", "campaign", "ticks-15s.wav"), "ticks-15s-v1");
    writeFileSync(join(master, "sound-6s.json"), sheet(6, "assets/campaign/ticks-6s.wav", 0));
    writeFileSync(join(master, "sound-15s.json"), sheet(15, "assets/campaign/ticks-15s.wav", 0));

    const [p6, p15, pSilent] = campaignPlans(board, {
      aspects: ["1:1"],
      extraScenes: manifest.extraScenes,
      cuts: [
        { ...silentFirst, music: { src: "assets/campaign/mix-6s.wav" }, sound: "sound-6s.json" },
        { ...manifest.cuts[1], music: { src: "assets/campaign/mix-15s.wav" }, sound: "sound-15s.json" },
        { seconds: 7, intent: "Silent fallback cut.", shots: [{ ...run, duration: 4 }, mark] },
      ],
    });

    const slug6 = prepareVariant("master", p6, root);
    const slug15 = prepareVariant("master", p15, root);
    const slugSilent = prepareVariant("master", pSilent, root);

    // Per-cut isolation: only referenced audio & cue sheet enter each variant.
    expect(existsSync(join(root, slug6, "sound.json"))).toBe(true);
    expect(existsSync(join(root, slug6, "assets", "body.png"))).toBe(true);
    expect(existsSync(join(root, slug6, "assets", "campaign", "mix-6s.wav"))).toBe(true);
    expect(existsSync(join(root, slug6, "assets", "campaign", "mix-6s.vtt"))).toBe(true);
    expect(existsSync(join(root, slug6, "assets", "campaign", "ticks-6s.wav"))).toBe(true);
    expect(existsSync(join(root, slug6, "assets", "mix.wav"))).toBe(false);
    expect(existsSync(join(root, slug6, "assets", "campaign", "mix-15s.wav"))).toBe(false);

    expect(existsSync(join(root, slugSilent, "sound.json"))).toBe(false);
    expect(existsSync(join(root, slugSilent, "assets", "body.png"))).toBe(true);
    expect(existsSync(join(root, slugSilent, "assets", "mix.wav"))).toBe(false);
    expect(existsSync(join(root, slugSilent, "assets", "campaign", "mix-6s.wav"))).toBe(false);

    const rev6 = stampReview(slug6);
    const rev15 = stampReview(slug15);
    const revSilent = stampReview(slugSilent);
    expect(validReview(slug6, rev6.iterDir, rev6.hash)).toBeTruthy();
    expect(validReview(slug15, rev15.iterDir, rev15.hash)).toBeTruthy();
    expect(validReview(slugSilent, revSilent.iterDir, revSilent.hash)).toBeTruthy();

    // Changing master audio leaves all campaign variants and their reviews intact.
    writeFileSync(join(master, "assets", "mix.wav"), "master-mix-v2");
    expect(prepareVariant("master", p6, root)).toBe(slug6);
    expect(prepareVariant("master", p15, root)).toBe(slug15);
    expect(prepareVariant("master", pSilent, root)).toBe(slugSilent);

    // Changing 6s mix invalidates 6s (new variant slug + new sourceHash), leaving 15s and silent valid.
    writeFileSync(join(master, "assets", "campaign", "mix-6s.wav"), "mix-6s-v2");
    const slug6AfterMix = prepareVariant("master", p6, root);
    expect(slug6AfterMix).not.toBe(slug6);
    const newHash6 = sourceHash(slug6AfterMix, join(root, slug6AfterMix)).combined;
    expect(newHash6).not.toBe(rev6.hash);
    expect(validReview(slug6, rev6.iterDir, newHash6)).toBeUndefined();
    expect(prepareVariant("master", p15, root)).toBe(slug15);
    expect(validReview(slug15, rev15.iterDir, sourceHash(slug15, join(root, slug15)).combined)).toBeTruthy();
    expect(prepareVariant("master", pSilent, root)).toBe(slugSilent);
    expect(validReview(slugSilent, revSilent.iterDir, sourceHash(slugSilent, join(root, slugSilent)).combined)).toBeTruthy();

    // Changing 6s sound.json cue sheet also invalidates 6s while leaving 15s and silent valid.
    writeFileSync(join(master, "sound-6s.json"), sheet(6, "assets/campaign/ticks-6s.wav", -2));
    const slug6AfterSheet = prepareVariant("master", p6, root);
    expect(slug6AfterSheet).not.toBe(slug6AfterMix);
    expect(prepareVariant("master", p15, root)).toBe(slug15);
    expect(prepareVariant("master", pSilent, root)).toBe(slugSilent);

    // Missing or symlinked sound inputs are rejected cleanly without leaving stage dirs.
    rmSync(join(master, "assets", "campaign", "mix-15s.wav"));
    expect(() => prepareVariant("master", p15, root)).toThrow(/Missing campaign sound input/);
    symlinkSync(join(master, "assets", "mix.wav"), join(master, "assets", "campaign", "mix-15s.wav"));
    expect(() => prepareVariant("master", p15, root)).toThrow(/Unsupported/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("a cut timed to its own music resolves without changing the raw plan",()=>{
  const grid = {bpm:120,beatsPerBar:4,beats:Array.from({length:17},(_,i)=>i/2),bars:[0,2,4,6],hits:[],span:[0,8] as [number,number]};
  const raw = structuredClone(board);
  raw.scenes.find((s:{id:string})=>s.id===run.id).duration={beats:8};
  const [cut]=campaignPlans(raw,{aspects:["16:9"],cuts:[{...silentFirst,music:{src:"assets/test.wav"},
    shots:[{...run,duration:undefined},{...mark,duration:2,review:[]}]}]},new Map([[first.seconds,grid]]));
  expect(cut.resolved.scenes[0].duration).toBe(4);
  expect(cut.storyboard.scenes[0].duration).toEqual({beats:8});
});

it("keeps board sheets out of campaigns",()=>{
  expect(()=>campaignPlans(board,{...manifest,cuts:[{...first,sound:"./board/cues.json"}]})).toThrow(/cannot come from board/);
});
