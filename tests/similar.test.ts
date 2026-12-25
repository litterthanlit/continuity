/**
 * `ct similar`: what a film's structure shares with the other films'. The library reads the repo's own
 * films (write: false); the command runs as a child process against a throwaway workspace.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { buildProject, type BuildResult } from "../src/build/build.js";
import { fingerprint, likeness, describe as say, type Fingerprint } from "../src/cli/lib/similar.js";
import { PKG_ROOT } from "../src/paths.js";

const FILMS = ["example-launch", "example-type", "example-beat", "example-logo", "kora", "tempo"];
const builds: Record<string, BuildResult> = {};
const prints: Record<string, Fingerprint> = {};

beforeAll(async () => {
  for (const slug of FILMS) {
    builds[slug] = await buildProject(slug, { write: false });
    prints[slug] = fingerprint(builds[slug]);
  }
}, 60_000);

const between = (a: string, b: string) => likeness(prints[a], prints[b]);

type Scene = NonNullable<BuildResult["storyboard"]>["scenes"][number];
type Tween = NonNullable<BuildResult["timeline"]>["scenes"][number]["tweens"][number];

/** example-type with its first scene's storyboard entry, or its camera, changed. */
function opened(patch: Partial<Scene>, camera?: Array<Partial<Tween>>): Fingerprint {
  const b = builds["example-type"];
  const [sc, ...others] = b.storyboard!.scenes;
  const [first, ...rest] = b.timeline!.scenes;
  const tweens = camera
    ? [
        ...first.tweens.filter((t) => t.kind !== "camera"),
        ...camera.map((c) => ({ target: "hook.camera", kind: "camera" as const, start: 0, duration: 1, ease: { type: "linear" as const }, props: {}, ...c })),
      ]
    : first.tweens;
  return fingerprint({ ...b, storyboard: { ...b.storyboard!, scenes: [{ ...sc, ...patch }, ...others] }, timeline: { ...b.timeline!, scenes: [{ ...first, tweens }, ...rest] } });
}

describe("likeness", () => {
  it("a copy scores 1 in every part", () => {
    for (const slug of FILMS) {
      for (const [part, v] of Object.entries(likeness(prints[slug], fingerprint(builds[slug])))) {
        if (v !== null) expect(v, `${slug} ${part}`).toBeCloseTo(1, 9);
      }
    }
  });

  it("it reads the same in both directions", () => {
    for (const a of FILMS) for (const b of FILMS) expect(between(a, b)).toEqual(between(b, a));
  });

  it("changing the opening changes the opening", () => {
    const b = builds["example-type"];
    const [first, ...rest] = b.timeline!.scenes;
    const [sc, ...others] = b.storyboard!.scenes;
    const l = likeness(
      prints["example-type"],
      fingerprint({
        ...b,
        storyboard: { ...b.storyboard!, scenes: [{ ...sc, register: "energetic" }, ...others] },
        timeline: { ...b.timeline!, scenes: [{ ...first, tweens: first.tweens.filter((t) => t.kind !== "camera") }, ...rest] },
      }),
    );
    expect(l.opening).toBeLessThan(1);
    expect(l.structure).toBe(1);
    expect(l.joins).toBe(1);
    expect(l.moves).toBeCloseTo(1, 9);
  });

  it("the same film cut twice as slowly is not the same pacing", () => {
    const b = builds["example-type"];
    const t = b.timeline!;
    const slow = fingerprint({ ...b, timeline: { ...t, duration: t.duration * 2, scenes: t.scenes.map((s) => ({ ...s, start: s.start * 2, duration: s.duration * 2 })) } });
    const l = likeness(prints["example-type"], slow);
    expect(l.structure).toBeCloseTo(0.5, 9);
    expect(say("slow", l)).not.toContain("pacing");
  });

  it("the same holds in the same order score 1", () => {
    const a: Fingerprint = { ...prints["kora"], structure: [2, 5, 3] };
    expect(likeness(a, { ...prints["example-type"], structure: [2, 5, 3] }).structure).toBe(1);
  });

  it("twice the shots halves the count factor", () => {
    const of = (structure: number[]): Fingerprint => ({ ...prints["kora"], structure });
    expect(likeness(of([2, 2]), of([2, 2, 2, 2])).structure).toBe(0.5);
    // A zero hold matches only another zero hold.
    expect(likeness(of([0]), of([0])).structure).toBe(1);
    expect(likeness(of([0]), of([2])).structure).toBe(0);
  });

  it("leaves a join's tweens out of the moves", () => {
    const b = builds["example-launch"];
    const t = b.timeline!;
    expect(t.scenes.some((s) => s.tweens.some((w) => w.kind === "transition"))).toBe(true);
    const bare = fingerprint({ ...b, timeline: { ...t, scenes: t.scenes.map((s) => ({ ...s, tweens: s.tweens.filter((w) => w.kind !== "transition") })) } });
    expect(prints["example-launch"].moves).toEqual(bare.moves);
  });

  it("a hold runs to the next scene's start, so an overlap is counted once", () => {
    // `check` lasts 2.2s and its dip into `end` takes the last 0.5s of it.
    const holds = [2.4, 2, 2.4, 3, 1.7, 2.8];
    expect(prints["example-type"].structure).toHaveLength(holds.length);
    prints["example-type"].structure.forEach((v, i) => expect(v).toBeCloseTo(holds[i], 9));
  });

  it("matches scenes by the nearest place in the other film", () => {
    const of = (structure: number[]): Fingerprint => ({ ...prints["kora"], structure });
    // [1, 4] is read as [1, 4, 4] over three places, and as [1, 1, 4, 4] over four.
    expect(likeness(of([1, 4]), of([1, 4, 4])).structure).toBeCloseTo(2 / 3, 9);
    expect(likeness(of([1, 4]), of([1, 1, 4, 4])).structure).toBeCloseTo(1 / 2, 9);
  });

  it("changing one join for another costs one edit", () => {
    const of = (joins: string[]): Fingerprint => ({ ...prints["kora"], joins });
    expect(likeness(of(["cut", "dip"]), of(["cut", "push"])).joins).toBe(0.5);
  });

  it("the last scene's transition is not a join", () => {
    const b = builds["example-type"];
    const scenes = b.storyboard!.scenes;
    const ending = [...scenes.slice(0, -1), { ...scenes.at(-1)!, transition: { type: "dip" as const, duration: 0.5 } }];
    expect(fingerprint({ ...b, storyboard: { ...b.storyboard!, scenes: ending } }).joins).toEqual(["cut", "cut", "cut", "cut", "dip"]);
  });

  it("covers every cell of an anchor's span, and no decor", () => {
    const { framing } = opened({
      elements: [
        { id: "l1", role: "headline", anchor: "C3:B2" },
        { id: "l2", role: "body", anchor: "E5" },
        { id: "mark", role: "decor", anchor: "A1" },
        { id: "bare", anchor: "F6" },
      ],
    });
    expect(framing[0]).toEqual(["B2", "B3", "C2", "C3", "E5"]);
  });

  it("reads push, pull, pan, any other move and stillness from the camera", () => {
    const moves = (...camera: Array<Partial<Tween>>) => opened({}, camera).opening.filter((k) => k.startsWith("camera:"));
    expect(moves({ props: { scale: [1, 1.03] } })).toEqual(["camera:push"]);
    expect(moves({ props: { scale: [1.2, 1] } })).toEqual(["camera:pull"]);
    expect(moves({ props: { x: [0, 40] } })).toEqual(["camera:pan"]);
    expect(moves({ props: { rotate: [0, 4] } })).toEqual(["camera:move"]);
    expect(moves({ props: { rotateY: [null, 8] } })).toEqual(["camera:move"]);
    expect(moves({ props: { z: [0, 200] } })).toEqual(["camera:move"]);
    expect(moves({ props: { scale: [1, 1], x: [0, 0] } })).toEqual(["camera:still"]);
    expect(moves()).toEqual(["camera:still"]);
    // A later tween starts where the one before it left the camera.
    expect(moves({ props: { x: [0, 40] } }, { start: 1, props: { x: [null, 40] } })).toEqual(["camera:pan"]);
    expect(moves({ props: { x: [40, 40] } }, { start: 1, props: { x: [null, 40] } })).toEqual(["camera:still"]);
  });

  it("puts the first scene's roles and its own register in the opening", () => {
    const { opening } = opened({ register: "energetic", elements: [{ id: "l1", role: "stat" }, { id: "l2", role: "cta" }] });
    expect(opening.filter((k) => k.startsWith("role:"))).toEqual(["role:cta", "role:stat"]);
    expect(opening.filter((k) => k.startsWith("register:"))).toEqual(["register:energetic"]);
  });

  it("does not count scenes where neither film says where anything sits", () => {
    const of = (framing: string[][]): Fingerprint => ({ ...prints["kora"], structure: framing.map(() => 2), framing });
    const at = (k: number, cell: string) => of(Array.from({ length: 10 }, (_, i) => (i === k ? [cell] : [])));
    // The one anchored scene of each sits in opposite corners.
    expect(likeness(at(0, "A1"), at(0, "F6")).framing).toBe(0);
    expect(likeness(at(0, "A1"), at(5, "F6")).framing).toBe(0);
    // One pair shares half, one has cells on one side only, one on neither.
    expect(likeness(of([["A1", "A2"], [], ["B1"]]), of([["A1"], [], []])).framing).toBe(0.25);
    // Both anchor something, but resampling four scenes onto two skips both anchored ones: no pair is left.
    expect(likeness(of([["A1"], [], [], []]), of([[], []])).framing).toBeNull();
    expect(likeness(of([[], []]), of([[], []])).framing).toBeNull();
  });

  it("two films without a join say nothing about joins", () => {
    const one = (opening: string[]): Fingerprint => ({ opening, structure: [3], joins: [], moves: {}, framing: [[]] });
    const l = likeness(one(["a"]), one(["b"]));
    expect(l.joins).toBeNull();
    // opening 0, structure and moves 1: the weights of joins and framing are shared out.
    expect(l.overall).toBeCloseTo((0.15 + 0.25) / (0.25 + 0.15 + 0.25), 9);
    expect(likeness(one(["a"]), { ...one(["a"]), structure: [3, 3], joins: ["cut"], framing: [[], []] }).joins).toBe(0);
  });

  it("unlike films score lower than like ones", () => {
    const like = between("example-launch", "example-type").overall;
    expect(like).toBeGreaterThan(between("example-launch", "tempo").overall);
    expect(between("example-type", "kora").overall).toBeLessThan(like);
  });

  it("a film with no anchors is still compared", () => {
    const l = between("kora", "example-type");
    expect(l.framing).toBeNull();
    expect(Number.isFinite(l.overall)).toBe(true);
  });

  it("a film of one still scene divides by nothing", () => {
    const bare: Fingerprint = { opening: [], structure: [3], joins: [], moves: {}, framing: [[]] };
    expect(likeness(bare, bare)).toEqual({ overall: 1, opening: 1, structure: 1, joins: null, moves: 1, framing: null });
    for (const v of Object.values(likeness(bare, prints["example-type"]))) if (v !== null) expect(Number.isFinite(v)).toBe(true);
  });

  it("says which parts are shared", () => {
    const all = { overall: 1, opening: 0.7, structure: 1, joins: 1, moves: 1, framing: 1 };
    expect(say("other", all)).toBe("other: opens in a similar way; similar pacing; similar joins; similar moves; similar framing");
    expect(say("other", { ...all, opening: 0.69, structure: 0, joins: null, moves: 0, framing: null })).toBe("other: no part stands out");
  });
});

describe("ct similar", () => {
  let root: string;
  const projects = () => join(root, "projects");

  /** A copy of example-type under another name, its storyboard changed by `edit`. */
  function copy(name: string, edit?: (sb: { theme: string; title: string; register?: string; scenes: Array<{ text: Record<string, string> }> }) => void) {
    const dir = join(projects(), name);
    cpSync(join(PKG_ROOT, "projects", "example-type"), dir, { recursive: true, filter: (s) => basename(s) !== ".continuity" });
    if (edit) {
      const file = join(dir, "storyboard.json");
      const sb = JSON.parse(readFileSync(file, "utf8"));
      edit(sb);
      writeFileSync(file, JSON.stringify(sb));
    }
  }

  /** Takes these films away again when the test ends, pass or fail. */
  function remove(...names: string[]) {
    onTestFinished(() => names.forEach((name) => rmSync(join(projects(), name), { recursive: true, force: true })));
  }

  function broken(name: string) {
    mkdirSync(join(projects(), name), { recursive: true });
    writeFileSync(join(projects(), name, "storyboard.json"), "{");
  }

  function ct(args: string[]): Promise<{ code: number | null; out: string; result: Record<string, unknown> }> {
    const file = join(root, "result.json");
    rmSync(file, { force: true });
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [join(PKG_ROOT, "bin", "ct.mjs"), "similar", ...args], {
        cwd: root,
        env: { ...process.env, CT_ROOT: root, CT_RESULT_FILE: file },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
      child.stderr.on("data", (d: Buffer) => (out += d.toString("utf8")));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, out, result: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {} }));
    });
  }

  type Match = { slug: string; overall: number; says: string };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ct-similar-"));
    writeFileSync(join(root, "continuity.json"), "{}");
    mkdirSync(projects());
    writeFileSync(join(projects(), "package.json"), '{"type":"module"}');
    copy("film");
  }, 60_000);

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("says there is nothing to compare with", async () => {
    const r = await ct(["film"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("nothing to compare with");
    expect(r.result).toMatchObject({ slug: "film", compared: [], matches: [] });
  });

  it("recolouring and rewording barely change it", async () => {
    copy("recoloured", (sb) => {
      sb.theme = "litt-light";
      sb.title = "Another film";
      // In front of the old words: the scenes pick some out (`see`), and must still find them.
      for (const sc of sb.scenes) for (const [k, v] of Object.entries(sc.text)) sc.text[k] = `New ${v}`;
    });
    const r = await ct(["film", "--against", "recoloured"]);
    expect(r.code).toBe(0);
    expect(r.result.skipped).toEqual([]);
    expect((r.result.matches as Match[])[0].overall).toBeGreaterThanOrEqual(0.95);
  });

  it("a high score does not fail", async () => {
    const r = await ct(["film"]);
    expect(r.code).toBe(0);
    expect((r.result.matches as Match[])[0]).toMatchObject({ slug: "recoloured", overall: 1 });
    expect(r.out).toMatch(/1\.00 {2}recoloured +opens in a similar way/);
    expect(r.out).toContain("Advice only: high likeness is not a fault, and a series may want it.");
  });

  it("lists the most alike first, and no more than --top", async () => {
    // Its name sorts before `recoloured`, its score after.
    copy("aaa-energetic", (sb) => (sb.register = "energetic"));
    const r = await ct(["film"]);
    const matches = r.result.matches as Match[];
    expect(matches.map((m) => m.slug)).toEqual(["recoloured", "aaa-energetic"]);
    expect(matches[0].overall).toBeGreaterThan(matches[1].overall);
    expect(r.out.indexOf("recoloured")).toBeLessThan(r.out.indexOf("aaa-energetic"));
    const one = await ct(["film", "--top", "1"]);
    expect((one.result.matches as Match[]).map((m) => m.slug)).toEqual(["recoloured"]);
    expect(one.out).not.toContain("aaa-energetic");
    rmSync(join(projects(), "aaa-energetic"), { recursive: true, force: true });
  });

  it("takes each name in --against once, and not the film itself", async () => {
    const twice = await ct(["film", "--against", "recoloured,recoloured"]);
    expect(twice.result.compared).toEqual(["recoloured"]);
    expect(twice.result.matches).toHaveLength(1);
    for (const list of ["recoloured,", ""]) {
      const empty = await ct(["film", `--against=${list}`]);
      expect(empty.code).toBe(2);
      expect(empty.out).toContain("--against has an empty entry");
    }
    const self = await ct(["film", "--against", "recoloured,projects/film"]);
    expect(self.code).toBe(2);
    expect(self.out).toContain("--against names film itself");
  });

  it("a film that does not build is named, not fatal", async () => {
    broken("broken");
    const r = await ct(["film"]);
    expect(r.code).toBe(0);
    expect(r.result.skipped).toEqual(["broken"]);
    expect(r.out).toContain("broken");
  });

  it("fails when the film asked about does not build, or is not one", async () => {
    expect((await ct(["broken"])).code).toBe(1);
    const unknown = await ct(["film", "--against", "nope"]);
    expect(unknown.code).toBe(2);
    expect(unknown.out).toContain("nope");
    expect((await ct(["film", "--top", "0"])).code).toBe(2);
  });

  it("trial and campaign copies are left out", async () => {
    // The names `ct campaign` and `ct critic` give: a cut's length, shape and hash; mkdtemp's six characters.
    const trial = "film-trial-aB3xY9";
    const cut = "film-campaign-6s-1x1-0123456789ab";
    const copies = [trial, cut, `${cut}-trial-Zz9aa1`, `${trial}-campaign-6s-1x1-0123456789ab`];
    for (const name of [...copies, "_gallery", "bench-one"]) copy(name);
    remove(...copies, "_gallery", "bench-one", "bench-two");
    const r = await ct(["film", "--top", "10"]);
    expect(r.result.compared).toEqual(["recoloured"]);
    // From a copy, its master and the master's other copies are left out: so are a trial of a cut and a cut of a trial.
    for (const from of copies) expect((await ct([from])).result.compared).toEqual(["recoloured"]);
    // Named in --against, they are compared.
    expect((await ct([trial, "--against", `${cut},film`])).result.compared).toEqual([cut, "film"]);
    // A bench run sees the other bench runs.
    copy("bench-two");
    expect((await ct(["bench-one"])).result.compared).toContain("bench-two");
  });

  it("a film whose name only reads like a copy's is not one", async () => {
    // "launch" and "signup" are six letters, like a trial's suffix, but there is no film `free`.
    const names = ["free-trial-launch", "free-trial-signup", "free-trial-pricing", "summer-campaign-teaser", "summer-campaign-recap", "film-trial-results", "film-campaign-teaser"];
    for (const name of names) copy(name);
    remove(...names);
    for (const from of ["film", ...names]) {
      const { compared } = (await ct([from, "--top", "10"])).result as { compared: string[] };
      expect(compared, from).toEqual(["film", "recoloured", ...names].filter((n) => n !== from).sort());
    }
  });
});
