/**
 * `ct similar`: what a film's structure shares with earlier ones. The library reads the repo's own
 * films (write: false); the command runs as a child process against a throwaway workspace.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
});

const between = (a: string, b: string) => likeness(prints[a], prints[b]);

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
    expect(say("slow", l)).not.toContain("same pacing");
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
    expect(likeness(bare, bare)).toEqual({ overall: 1, opening: 1, structure: 1, joins: 1, moves: 1, framing: null });
    for (const v of Object.values(likeness(bare, prints["example-type"]))) if (v !== null) expect(Number.isFinite(v)).toBe(true);
  });

  it("says which parts are shared", () => {
    const all = { overall: 1, opening: 0.7, structure: 1, joins: 1, moves: 1, framing: 1 };
    expect(say("other", all)).toBe("other: opens the same way; same pacing; same joins; similar moves; similar framing");
    expect(say("other", { ...all, opening: 0.69, structure: 0, joins: 0, moves: 0, framing: null })).toBe("other: little in common");
  });
});

describe("ct similar", () => {
  let root: string;
  const projects = () => join(root, "projects");

  /** A copy of example-type under another name, its storyboard changed by `edit`. */
  function copy(name: string, edit?: (sb: { theme: string; title: string; scenes: Array<{ text: Record<string, string> }> }) => void) {
    const dir = join(projects(), name);
    cpSync(join(PKG_ROOT, "projects", "example-type"), dir, { recursive: true, filter: (s) => basename(s) !== ".continuity" });
    if (edit) {
      const file = join(dir, "storyboard.json");
      const sb = JSON.parse(readFileSync(file, "utf8"));
      edit(sb);
      writeFileSync(file, JSON.stringify(sb));
    }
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
  });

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
    expect(r.out).toMatch(/1\.00 {2}recoloured +opens the same way/);
    expect(r.out).toContain("Advice only: high likeness is not a fault, and a series may want it.");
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
    for (const name of ["film-trial-abc", "film-campaign-6s-1x1-abc", "_gallery", "bench-one"]) copy(name);
    const r = await ct(["film", "--top", "10"]);
    expect(r.result.compared).toEqual(["recoloured"]);
    // From the copy, its master is left out too; a bench run sees the other bench runs.
    expect((await ct(["film-trial-abc"])).result.compared).not.toContain("film");
    expect((await ct(["film-campaign-6s-1x1-abc"])).result.compared).not.toContain("film");
    copy("bench-two");
    expect((await ct(["bench-one"])).result.compared).toContain("bench-two");
  });
});
