import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignPlans } from "../src/spec/campaign.js";
import { planRevision, revisionSchema, type RevisionRequest } from "../src/spec/revision.js";
import { parseStoryboard, sceneTimings, type Storyboard } from "../src/spec/storyboard.js";

const read = (file: string) => JSON.parse(readFileSync("projects/tempo/" + file + ".json", "utf8"));
const tempo = campaignPlans(read("storyboard"), read("campaign")).find(p => p.seconds === 15 && p.aspect === "16:9")!.resolved;
const request: RevisionRequest = {
  version: 1,
  locks: [
    { scene: "set", kind: "picture" },
    { scene: "set", kind: "timing" },
    { scene: "mark", kind: "copy" },
    { scene: "mark", kind: "audio", from: 6, to: 46 },
  ],
  edits: [{ scene: "detail", at: 9.5, frames: -30 }, { scene: "mark", at: 11, frames: 30 }],
};

function source(fps = 30, transition = false): Storyboard {
  const film = parseStoryboard({
    title: "Test", format: { aspect: "16:9", fps },
    scenes: ["a", "b", "c", "d"].map((id, i) => ({
      id, duration: 2, intent: "Test shot", text: { title: "Old" },
      transition: transition && i < 2 ? { type: "crossfade", duration: 0.5 } : undefined,
    })),
  });
  if (!film.ok) throw Error(film.issues.join());
  return film.value;
}

function change(edits: RevisionRequest["edits"], locks: RevisionRequest["locks"] = [{ scene: "a", kind: "copy" }]): RevisionRequest {
  return { version: 1, locks, edits };
}

describe("revision request", () => {
  it.each([
    { version: 2 },
    { approved: true },
    { locks: [] },
    { locks: [{ kind: "timing", from: 0, scene: "set" }] },
    { locks: [{ kind: "copy", to: 10, scene: "set" }] },
    { locks: [{ kind: "audio", from: 2, to: 2, scene: "set" }] },
    { locks: [{ kind: "audio", from: -1, scene: "set" }] },
    { locks: [{ kind: "picture", from: 0, to: 13, scene: "set" }, { kind: "picture", from: 12, scene: "set" }] },
    { edits: [{ scene: "run", frames: 1.5 }] },
    { edits: [{ scene: "run", frames: 0 }] },
    { edits: [{ scene: "run", at: -1, frames: 1 }] },
    { edits: [{ scene: "run", frames: 1, text: { label: "One" } }] },
    { edits: [{ scene: "mark", text: {} }] },
    { edits: [{ scene: "run", frames: 1 }, { scene: "run", frames: 2 }] },
    { edits: [{ scene: "mark", text: { line: "A" } }, { scene: "mark", text: { line: "B" } }] },
  ])("rejects ambiguous or malformed instructions (%#)", patch => {
    expect(revisionSchema.safeParse({ ...request, ...patch }).success).toBe(false);
  });

  it("can establish pins even before an edit is known", () => {
    const plan = planRevision(tempo, { ...request, edits: [] });
    expect(plan).toMatchObject({ ok: true, changes: [], projectedFrames: 450 });
    expect(plan.storyboard).toEqual(tempo);
    expect(plan.ranges.every(r => r.before === r.after)).toBe(true);
  });
});

describe("planning a directed edit", () => {
  it("trims Tempo detail, holds the wordmark and places the same audio range one second earlier", () => {
    const original = structuredClone(tempo);
    const plan = planRevision(tempo, request);
    expect(plan.conflicts).toEqual([]);
    expect(plan).toMatchObject({ ok: true, fps: 30, frames: 450, projectedFrames: 450, alternatives: [] });
    expect(plan.ranges).toEqual([
      { scene: "set", kind: "picture", before: 0, after: 0, count: 90 },
      { scene: "set", kind: "timing", before: 0, after: 0, count: 90 },
      { scene: "mark", kind: "copy", before: 330, after: 300, count: 120 },
      { scene: "mark", kind: "audio", before: 336, after: 306, count: 40 },
    ]);
    expect(plan.changes).toMatchObject([
      { scene: "run", before: 90, after: 90, framesBefore: 150, framesAfter: 150 },
      { scene: "detail", before: 240, after: 240, framesBefore: 90, framesAfter: 60 },
      { scene: "mark", before: 330, after: 300, framesBefore: 120, framesAfter: 150 },
    ]);
    expect(plan.changes[1].dependencies.join()).toMatch(/run.*mark.*sound/);
    expect(plan.changes[2].dependencies.join()).toContain("Campaign review at frame 398");
    expect(sceneTimings(plan.storyboard).duration).toBe(15);
    expect(tempo).toEqual(original);
  });

  it("only proposes viable compensations, without silently rebalancing", () => {
    const add = [{ scene: "mark", frames: 30 }];
    const plan = planRevision(tempo, { ...request, edits: add });
    expect(plan).toMatchObject({ ok: false, frames: 450, projectedFrames: 480 });
    expect(plan.alternatives).toContain("Trim detail by 30 frames.");
    expect(plan.alternatives.join()).not.toContain("Trim set");
    expect(plan.storyboard.scenes.find(s => s.id === "detail")?.duration).toBe(3);
    const blocked = planRevision(tempo, { ...request, edits: add,
      locks: [...request.locks, { scene: "run", kind: "timing" }, { scene: "detail", kind: "picture" }] });
    expect(blocked.alternatives).toEqual([
      "Keep the original 450 frames and omit the duration changes.",
      "Request a separate 480-frame cut and review its timing independently.",
    ]);
  });

  it("protects absolute timing independently from movable visual content", () => {
    const edits = [{ scene: "a", frames: 10 }, { scene: "c", frames: -10 }];
    const unlocked = planRevision(source(), change(edits, [{ scene: "b", kind: "picture" }]));
    expect(unlocked).toMatchObject({ ok: true, ranges: [{ before: 60, after: 70, count: 60 }] });
    const locked = planRevision(source(), change(edits, [{ scene: "b", kind: "timing" }]));
    expect(locked.conflicts.join()).toContain("Locked timing of b");
  });

  it("counts transitions in each scene interval and never trims through a protected range", () => {
    const film = source(30, true);
    const edits = [{ scene: "b", frames: -10 }, { scene: "c", frames: 10 }];
    const ok = planRevision(film, change(edits, [{ scene: "b", kind: "picture", to: 50 }]));
    expect(ok).toMatchObject({ ok: true, frames: 210, ranges: [{ before: 45, count: 50 }] });
    expect(ok.changes[0].dependencies.join()).toContain("crossfade");
    const no = planRevision(film, change(edits, [{ scene: "b", kind: "audio", from: 8, to: 51 }]));
    expect(no.conflicts.join()).toContain("protected audio");
    expect(planRevision(film, change([{ scene: "b", frames: -31 }, { scene: "c", frames: 31 }])).conflicts.join())
      .toContain("transitions overlap");
  });

  it.each([24, 25, 30, 60])("applies single-frame changes on the cumulative %i fps clock", fps => {
    for (const n of [-2, -1, 1, 2]) {
      const plan = planRevision(source(fps), change([{ scene: "b", frames: n }, { scene: "d", frames: -n }]));
      expect(plan.conflicts).toEqual([]);
      expect(plan.projectedFrames).toBe(8 * fps);
      expect(plan.changes[2]).toMatchObject({ scene: "c", after: 4 * fps + n, framesAfter: 2 * fps });
    }
  });

  it("matches notes against the original scene clock, excluding the out point", () => {
    expect(planRevision(tempo, { ...request, edits: [{ scene: "detail", frames: -30, at: 11 }, request.edits[1]] })
      .conflicts.join()).toContain("outside detail");
    expect(planRevision(tempo, { ...request, edits: [{ scene: "mark", frames: 30, at: 10.1 }, request.edits[0]] })
      .conflicts.join()).toContain("outside mark");
  });

  it("describes copy changes without returning the actual words in change notes", () => {
    const edits = [{ scene: "d", at: 6, text: { title: "Private replacement" } }];
    const plan = planRevision(source(), change(edits));
    expect(plan.ok).toBe(true);
    expect(plan.storyboard.scenes[3].text.title).toBe("Private replacement");
    expect(plan.changes.map(c => c.scene)).toEqual(["c", "d"]);
    expect(plan.changes[1].copyKeys).toEqual(["title"]);
    expect(JSON.stringify(plan.changes)).not.toContain("Private replacement");
    expect(planRevision(source(), change(edits, [{ scene: "d", kind: "copy" }])).conflicts.join()).toContain("Locked copy");
  });

  it("rejects missing references, invalid intervals and edits beyond the renderable timeline", () => {
    const plan = planRevision(source(), change([
      { scene: "unknown", frames: 10 }, { scene: "b", frames: -60 }, { scene: "d", text: { wrong: "Copy" } },
    ], [{ scene: "b", kind: "picture", to: 61 }, { scene: "missing", kind: "audio" }]));
    const all = plan.conflicts.join();
    for (const term of ["Unknown edit scene", "Unknown copy key", "positive duration", "original 60 frames", "Unknown protected scene"])
      expect(all).toContain(term);
    expect(plan.ok).toBe(false);
  });

  it("protects cues, campaign review points and the visible beat frame", () => {
    const trim = (scene: string, frames: number) => planRevision(tempo, change([
      { scene, frames: -frames }, { scene: "detail", frames },
    ], [{ scene: "mark", kind: "copy" }])).conflicts.join();
    expect(trim("mark", 30)).toContain("Invalid review time for mark");
    expect(trim("mark", 22)).toContain("loses the campaign review frame");
    expect(trim("run", 120)).toContain("beat tick");
    const film = source();
    film.music = { ...tempo.music!, stop: { scene: "b", at: 1.8 } };
    expect(planRevision(film, change([{ scene: "b", frames: -10 }, { scene: "c", frames: 10 }])).conflicts.join())
      .toContain("music.stop");
    film.music.stop = { scene: "b", at: { beat: 1 } };
    expect(planRevision(film, change([{ scene: "b", frames: -10 }, { scene: "c", frames: 10 }])).conflicts.join())
      .toContain("music grid");
  });

  it("preserves resolved music annotations and refuses to guess after shifting their start", () => {
    const film = source();
    film.scenes[1].span = { beats: 4 };
    film.scenes[1].beats = [{ id: "drop", at: 1, on: { beat: 2 } }];
    const unchanged = planRevision(film, change([{ scene: "c", frames: -1 }, { scene: "d", frames: 1 }]));
    expect(unchanged.ok).toBe(true);
    expect(unchanged.storyboard.scenes[1]).toEqual(film.scenes[1]);
    expect(planRevision(film, change([{ scene: "a", frames: -1 }, { scene: "d", frames: 1 }])).conflicts.join())
      .toContain("music grid");
    expect(planRevision(film, change([{ scene: "b", frames: -1 }, { scene: "d", frames: 1 }])).conflicts.join())
      .toContain("beat-based duration");
  });
});
