import { describe, expect, it } from "vitest";
import { handoff } from "../src/cli/lib/concept-handoff.js";
import { launchReview } from "../src/cli/lib/launch.js";
import { lintStoryboard } from "../src/lint/timeline.js";
import { resolveBoard } from "../src/spec/board.js";
import { campaignFrame } from "../src/spec/campaign.js";
import { conceptReviewSchema, conceptSetSchema, validateReview, type ConceptReview, type ConceptSet } from "../src/spec/concepts.js";
import { ASPECTS, LAUNCH_BEATS, parseStoryboard } from "../src/spec/storyboard.js";
import { directionSchema } from "../src/themes/direction.js";

function brief(): ConceptSet {
  const shared = {
    action: "Wind the timer to 25.", payoff: "A focus session has started.", feeling: "Quiet resolve",
    visualRule: "Keep one index mark fixed.", rhythm: "Pause before the first tick.", sound: "A dry click.",
    cost: "One dial model", risk: "The decrement disappears at phone width.", profile: "material", posterAt: 1.2,
  } as const;
  return {
    version: 1, title: "Focus timer", audience: "Writers", benefit: "Start a timer with one twist.",
    proof: "Timer demo, shot 3", cta: "Try it", budget: "One day", aspect: "4:5", duration: 30,
    routes: [
      { ...shared, id: "index", clip: "index.mp4", title: "A single twist",
        premise: "Setting the time is the start button.", mechanism: "Observe the ring in real time.",
        opening: "The dial sits at zero.", turn: "The ring reverses on release." },
      { ...shared, id: "echo", clip: "echo.mp4", title: "Trace the sound",
        premise: "Find the source of a mysterious click.", mechanism: "Rewind each tick to its cause.",
        opening: "A pulse dents the paper.", turn: "The pulse settles on the winding finger." },
      { ...shared, id: "parallel", clip: "parallel.mp4", title: "Two desks",
        premise: "One start gesture replaces a menu.", mechanism: "Compare two writers side by side.",
        opening: "Two pages wait.", turn: "One page fills while its neighbor waits." },
    ],
  };
}

function review(): ConceptReview {
  return {
    version: 1, digest: "a".repeat(64), independent: true, watched: true,
    routes: brief().routes.map(({ id, action, premise, turn, risk }) => ({
      id, specificity: action, logoSwap: "The timer gesture survives.", recall: premise, surprise: turn,
      weakness: risk, verdict: "present",
    })),
  };
}

describe("concept distinction", () => {
  it("allows shared product facts, action, outcome, cost and style", () => {
    expect(conceptSetSchema.parse(brief())).toEqual(brief());
  });

  it("holds the brief constant across exactly three routes", () => {
    const set = brief();
    expect(conceptSetSchema.safeParse({ ...set, routes: set.routes.slice(1) }).success).toBe(false);
    expect(conceptSetSchema.safeParse({ ...set, aspect: "5:4" }).success).toBe(false);
    expect(conceptSetSchema.safeParse({ ...set, budget: "   " }).success).toBe(false);
    expect(conceptSetSchema.safeParse({ ...set, duration: 241 }).success).toBe(false);
    expect(conceptSetSchema.safeParse({ ...set, duration: 9.0001 }).success).toBe(false);
    expect(conceptSetSchema.safeParse({ ...set, winner: "echo" }).success).toBe(false);
    Object.assign(set.routes[0], { proof: "different evidence" });
    expect(conceptSetSchema.safeParse(set).success).toBe(false);
  });

  it.each(["id", "title", "clip", "opening", "turn", "premise", "mechanism"] as const)("identifies the repeated %s", key => {
    const set = brief();
    set.routes[2][key] = set.routes[0][key];
    const parsed = conceptSetSchema.safeParse(set);
    expect(parsed.error?.issues[0]).toMatchObject({ path: ["routes", 2, key], message: expect.stringContaining("index") });
  });

  it("identifies palette, type and transition swaps even with changes in case or punctuation", () => {
    const set = brief();
    Object.assign(set.routes[1], {
      premise: "SETTING the time is the start button in blue!",
      opening: "The dial sits at zero with a red palette.",
      mechanism: "Observe the ring in real-time in bold sans serif.",
      turn: "The ring reverses on release with a crossfade.",
    });
    expect(conceptSetSchema.safeParse(set).error?.issues.map(i => i.path[2])).toEqual(["premise", "mechanism", "opening", "turn"]);
  });

  it.each([
    { id: "none" }, { id: "Not-valid" }, { id: "a--b" }, { clip: "../index.mp4" }, { clip: "sub/echo.mp4" },
    { clip: "index.mp4.jpg" }, { clip: "Index.MP4" }, { clip: "con.mp4" }, { id: "aux" }, { posterAt: -1 }, { profile: "unknown" },
    { risk: "x\u202edirectional" }, { title: "Test\n" }, { cost: "\u001b[0m" }, { sound: " " },
  ])("rejects malformed or unsafe route data %o", patch => {
    const set = brief();
    Object.assign(set.routes[0], patch);
    expect(conceptSetSchema.safeParse(set).success).toBe(false);
  });
});

describe("independent written review", () => {
  it("requires a watched, independent review of the exact route IDs, in any order", () => {
    const r = review();
    r.routes.reverse();
    expect(() => validateReview(brief(), conceptReviewSchema.parse(r))).not.toThrow();
    for (const patch of [{ watched: false }, { independent: false }, { digest: "short" }, { score: 9 }])
      expect(conceptReviewSchema.safeParse({ ...r, ...patch }).success).toBe(false);
    r.routes[0].id = "extra";
    expect(() => validateReview(brief(), conceptReviewSchema.parse(r))).toThrow(/extra/);
    r.routes[0].id = r.routes[1].id;
    expect(conceptReviewSchema.safeParse(r).success).toBe(false);
    r.routes.pop();
    expect(conceptReviewSchema.safeParse(r).success).toBe(false);
  });

  it("requires written observations and an alternative for a revision", () => {
    const r = review();
    r.routes[0].verdict = "revise";
    expect(conceptReviewSchema.safeParse(r).success).toBe(false);
    r.routes[0].alternative = "try again";
    expect(conceptReviewSchema.safeParse(r).success).toBe(false);
    r.routes[0].alternative = brief().routes[0].premise + " In teal.";
    expect(() => validateReview(brief(), conceptReviewSchema.parse(r))).toThrow(/new alternative/);
    r.routes[0].alternative = "Start on the click and pull back to the full dial.";
    expect(conceptReviewSchema.parse(r)).toEqual(r);
    expect(() => validateReview(brief(), r)).not.toThrow();
    r.routes[0].logoSwap = "yes";
    expect(conceptReviewSchema.safeParse(r).success).toBe(false);
  });
});

describe("concept to launch handoff", () => {
  it("preserves the shared house theme in both winning production sources", () => {
    const set = conceptSetSchema.parse({ ...brief(), theme: "litt-light" });
    const result = handoff(set, "echo");
    expect(result.direction.theme).toBe("litt-light");
    expect(result.storyboard).toMatchObject({ theme: "litt-light" });
    expect(conceptSetSchema.safeParse({ ...set, theme: "other" }).success).toBe(false);
  });

  it("carries only the chosen idea into production, with the claim still pending", () => {
    const set = conceptSetSchema.parse(brief());
    const result = handoff(set, "echo");
    const winner = set.routes[1];
    expect(directionSchema.parse(result.direction)).toEqual({
      reason: winner.premise, hook: winner.opening, action: winner.action, payoff: winner.payoff,
      profile: winner.profile, claims: [{ kind: "pending", text: set.benefit }],
    });
    for (const note of [set.proof, winner.mechanism, winner.risk, winner.turn, winner.sound, winner.rhythm])
      expect(result.treatment).toContain(note);
    for (const rejected of [set.routes[0], set.routes[2]])
      for (const note of [rejected.title, rejected.mechanism, rejected.premise, rejected.turn, rejected.opening])
        expect(JSON.stringify(result)).not.toContain(note);
    expect(() => handoff(set, "none")).toThrow();
    expect(() => handoff(set, "unknown")).toThrow();
    expect(set).toEqual(brief());
  });

  it.each([1, 6, 12.345, 30, 180, 239.999, 240])("creates four visible, reviewable launch beats in %ss", duration => {
    const set = conceptSetSchema.parse({ ...brief(), duration });
    const parsed = parseStoryboard(handoff(set, "parallel").storyboard);
    if (!parsed.ok) throw new Error(parsed.issues.join(", "));
    expect(lintStoryboard(parsed.value)).toEqual([]);
    expect(parsed.value.format.aspect).toBe(set.aspect);
    expect(parsed.value.scenes.map(s => s.text)).toEqual([{}, {}, {}, { cta: set.cta }]);
    const plan = launchReview(parsed.value).plan!;
    expect(plan.duration).toBe(duration);
    expect(plan.beats.map(b => b.launch)).toEqual(LAUNCH_BEATS);
    const winner = set.routes[2];
    expect(plan.beats.map(b => b.note)).toEqual([winner.opening, winner.action, winner.turn, winner.payoff]);
  });

  it.each(["16:9", "9:16", "4:5", "1:1"] as const)("gives ct board four distinct rough compositions inside %s safe areas", aspect => {
    const set = conceptSetSchema.parse({ ...brief(), aspect });
    const parsed = parseStoryboard(handoff(set, "index").storyboard);
    if (!parsed.ok) throw new Error(parsed.issues.join(", "));
    const board = resolveBoard(parsed.value, undefined, { master: aspect, art: () => undefined });
    expect(board.issues).toEqual([]);
    expect(board.panels.every(p => p.status === "rough" && p.rev === null)).toBe(true);
    const boxes = board.panels.map(p => Object.values(p.poses[0].items).map(i => i.box));
    expect(new Set(boxes.map(layout => JSON.stringify(layout))).size).toBe(4);
    const { width, height } = ASPECTS[aspect];
    const safe = campaignFrame(aspect);
    for (const [x, y, w, h] of boxes.flat()) {
      expect(x * width / 100).toBeGreaterThanOrEqual(safe.left);
      expect(y * height / 100).toBeGreaterThanOrEqual(safe.top);
      expect((x + w) * width / 100).toBeLessThanOrEqual(safe.right);
      expect((y + h) * height / 100).toBeLessThanOrEqual(safe.bottom);
    }
  });
});
