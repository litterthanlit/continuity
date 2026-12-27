import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { BoardArtifact } from "../src/cli/lib/board-artifact.js";
import type { Choice, Selection } from "../src/cli/lib/board-decisions.js";

let a: BoardArtifact;
let checks: typeof import("../src/cli/lib/board-decisions.js");
let command: typeof import("../src/cli/commands/board-review.js").boardReview;
const temp = mkdtempSync(join(tmpdir(), "ct-board-decisions-"));
const root = join(temp, "repo");
const priorRoot = process.env.CT_ROOT;
const priorDir = process.env.CT_BOARD_REVIEW_DIR;
let log: string;
let review: string | null;
let movie: string | undefined;
let missing: boolean;
let changed: boolean;
const fakeMovie = (retime = false, bend = false) => ({
  fps: 30,
  shots: ["product", "cta"].map((id, i) => ({
    id,
    from: i ? (retime ? 50 : 60) : 0,
    to: i ? 119 : retime ? 49 : 59,
    poses: [],
    movement: !i && bend ? "another curve" : "straight",
    beats: [],
    cues: i ? [{ frame: 70, label: "accent" }] : [],
    source: missing ? "missing" : "planned",
  })),
});

// All operator decisions below use invented evidence and an isolated decision log.
vi.mock("../src/cli/lib/board-artifact.js", () => ({
  boardArtifact: async () => a,
  assertCurrent: () => {
    if (changed) throw Error("changed during review");
  },
}));
vi.mock("../src/cli/commands/animatic.js", () => ({
  pastAnimatic: () => fakeMovie(),
  readAnimatic: () => movie && { digest: movie, page: "player.html", video: "timing.mp4", ...fakeMovie(movie[0] === "f", movie[0] === "1") },
}));
vi.mock("../src/cli/lib/board-critique.js", () => ({
  critiqueStatus: () => ({ review, ready: !!review, blockers: review ? [] : ["Needs critique"] }),
}));

beforeAll(async () => {
  delete process.env.CT_BOARD_REVIEW_DIR;
  process.env.CT_ROOT = root;
  mkdirSync(join(root, "projects"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, ".gitignore"), "projects/*/.continuity/\n");
  checks = await import("../src/cli/lib/board-decisions.js");
  command = (await import("../src/cli/commands/board-review.js")).boardReview;
});

let n = 0;
beforeEach(() => {
  delete process.env.CT_BOARD_REVIEW_DIR;
  const slug = "demo" + ++n;
  const dir = join(root, "projects", slug, ".continuity", "boards", "abcde123");
  mkdirSync(dir, { recursive: true });
  log = join(dir, "..", "..", "board-decisions.jsonl");
  const ids = ["product", "cta"];
  a = {
    slug,
    id: "abcde123",
    dir,
    digest: "a".repeat(64),
    panels: ids.map((id, i) => ({
      id,
      scene: id,
      rev: i ? null : "1234abcd",
      images: [id + ".png"],
      shot: i + 1,
      picture: i ? "Built frame" : "Drawn",
      from: i * 60,
      to: i * 60 + 59,
      poses: [],
      sound: [],
    })),
    view: {
      aspect: "16:9",
      board: { frames: 120, fps: 30 },
      storyboard: { theme: "litt-dark", scenes: ids.map((id) => ({ id, intent: id, duration: 2, beats: [] })) },
    },
  } as unknown as BoardArtifact;
  for (const id of ids) writeFileSync(join(dir, id + ".png"), id);
  review = "b".repeat(64);
  movie = "c".repeat(64);
  missing = changed = false;
});

afterAll(() => {
  if (priorRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = priorRoot;
  if (priorDir === undefined) delete process.env.CT_BOARD_REVIEW_DIR;
  else process.env.CT_BOARD_REVIEW_DIR = priorDir;
  rmSync(temp, { recursive: true, force: true });
});

const status = (s: Selection = { scope: "all" }) => checks.reviewStatus(a, s);
const decide = (choice: Choice, s?: Selection) => checks.saveChoice(a, status(s), choice, "PRIVATE\u2028MARKER");

it("stores an explicit bundle privately, rejects one panel, and undoes by appending", () => {
  expect(status().approved).toBe(false);
  const approved = decide("approve");
  expect(status()).toMatchObject({ approved: true, look: { state: "approved" }, timing: { state: "approved" } });
  expect(JSON.stringify(status())).not.toContain("PRIVATE");
  expect(existsSync(join(log, "..", "state.json"))).toBe(false);
  const before = readFileSync(log, "utf8");
  expect(JSON.parse(before)).toMatchObject({
    id: approved,
    by: "operator",
    reason: "PRIVATE\u2028MARKER",
    digest: a.digest,
    review,
    animatic: movie,
  });
  expect(statSync(log).mode & 0o077).toBe(0);
  const rejection = decide("reject", { scope: "composition", panel: "product" });
  expect(status().panels.map((p) => p.state)).toEqual(["rejected", "approved"]);
  expect(status().approved).toBe(false);
  expect(status({ scope: "timing" }).approved).toBe(true);
  decide("undo");
  expect(status().history.at(-1)?.undoes).toBe(rejection);
  expect(status().approved).toBe(true);
  expect(readFileSync(log, "utf8").startsWith(before)).toBe(true);
  decide("undo");
  expect(status().look.state).toBe("pending");
  expect(() => decide("undo")).toThrow(/No previous/);
});

it("retains other compositions, binds the built frame bytes, and never crosses campaign scopes", () => {
  decide("approve");
  a.digest = "d".repeat(64);
  writeFileSync(join(a.dir, "cta.png"), "reframed");
  expect(status().panels.map((p) => p.state)).toEqual(["approved", "stale"]);
  expect(status().look.state).toBe("approved");
  expect(status().timing.state).toBe("stale");
  expect(() => decide("undo")).toThrow(/No previous/);
  a.panels[0].rev = "deadbeef";
  expect(status().look.state).toBe("stale");
  a.view.seconds = 15;
  expect(status().history).toHaveLength(0);
  decide("approve", { scope: "composition" });
  expect(status().panels.every((p) => p.state === "approved")).toBe(true);
  expect(status().approved).toBe(false);
  a.view.aspect = "9:16";
  expect(status().history).toHaveLength(0);
  expect(() => status({ scope: "composition", panel: "absent" })).toThrow(/panel/);
});

it("identifies a new path as a motion change without reporting a retime", () => {
  decide("approve");
  movie = "1".repeat(64);
  expect(status().timing.state).toBe("stale");
  expect(status().timingChanges).toEqual([{ panel: "product", changes: ["motion"] }]);
});

it("requires a fresh critique, valid playback and an explicit timing decision", () => {
  review = null;
  expect(() => decide("approve")).toThrow(/critique/);
  expect(existsSync(log)).toBe(false);
  decide("reject", { scope: "look" });
  review = "d".repeat(64);
  movie = undefined;
  decide("approve", { scope: "composition" });
  expect(() => decide("approve")).toThrow(/animatic/);
  movie = "e".repeat(64);
  missing = true;
  expect(() => decide("approve")).toThrow(/missing shots/);
  missing = false;
  decide("approve");
  movie = "f".repeat(64);
  expect(status().timing.state).toBe("stale");
  expect(status({ scope: "composition" }).approved).toBe(true);
  expect(status().timingChanges).toEqual([
    { panel: "product", changes: ["motion", "joins"] },
    { panel: "cta", changes: ["motion", "joins", "cues"] },
  ]);
  review = null;
  expect(status({ scope: "composition" }).approved).toBe(false);
});

it("aborts if evidence, the critique or another operator changed while the prompt was open", () => {
  const snapshot = status();
  const confirm = () => checks.saveChoice(a, snapshot, "approve", null);
  changed = true;
  expect(confirm).toThrow(/changed/);
  changed = false;
  review = "f".repeat(64);
  expect(confirm).toThrow(/changed/);
  review = snapshot.critique.review;
  movie = "f".repeat(64);
  expect(confirm).toThrow(/changed/);
  movie = snapshot.animatic!.digest;
  expect(existsSync(log)).toBe(false);
  decide("reject");
  expect(confirm).toThrow(/changed/);
  expect(status().history).toHaveLength(1);
});

it("uses the external private folder only when explicitly selected and safe", () => {
  process.env.CT_BOARD_REVIEW_DIR = root;
  expect(() => status()).toThrow(/outside/);
  process.env.CT_BOARD_REVIEW_DIR = ".";
  expect(() => status()).toThrow(/absolute/);
  process.env.CT_BOARD_REVIEW_DIR = temp;
  decide("approve");
  expect(existsSync(join(temp, a.slug + ".board-decisions.jsonl"))).toBe(true);
  expect(existsSync(log)).toBe(false);
  delete process.env.CT_BOARD_REVIEW_DIR;
  expect(status().approved).toBe(false);
});

it("checks Git rules when reading or writing and refuses linked logs", () => {
  const other = join(root, "private.txt");
  writeFileSync(other, "");
  symlinkSync(other, log);
  expect(() => decide("approve")).toThrow(/regular file/);
  rmSync(log);
  linkSync(other, log);
  expect(() => decide("approve")).toThrow(/regular file/);
  rmSync(log);
  writeFileSync(log, "");
  execFileSync("git", ["add", "-f", log], { cwd: root });
  expect(() => decide("approve")).toThrow(/ignored/);
  expect(readFileSync(other, "utf8")).toBe("");
  expect(() => status()).toThrow(/ignored/);
});

it("refuses a torn log instead of falling back to an old approval", () => {
  decide("approve");
  appendFileSync(log, '{"PRIVATE":');
  expect(() => status()).toThrow(/Incomplete board/);
  appendFileSync(log, "\n");
  expect(() => status()).toThrow(/Invalid board decision at line 2/);
});

it("CLI status is safe, --require fails closed, and no agent decision flags work over MCP", async () => {
  const run = (flags: Record<string, string | boolean>) => command.run({ _: [a.slug], flags });
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubEnv("CT_MCP", "1");
  try {
    expect(await run({ json: true })).toBe(0);
    expect(await run({ json: true, require: true })).toBe(1);
    for (const decision of ["approve", "reject", "undo"]) await expect(run({ decision })).rejects.toThrow(/interactive/);
    await expect(run({ decision: "approve", json: true })).rejects.toThrow(/interactive/);
    await expect(run({ decision: "approve", panel: "product", scope: "timing" })).rejects.toThrow(/composition/);
    await expect(run({ decision: "undo", panel: "product" })).rejects.toThrow(/Omit/);
    expect(existsSync(log)).toBe(false);
    decide("approve");
    expect(await run({ json: true, require: true })).toBe(0);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("PRIVATE");
  } finally {
    spy.mockRestore();
    vi.unstubAllEnvs();
  }
});
