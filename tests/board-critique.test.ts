import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { BoardArtifact } from "../src/cli/lib/board-artifact.js";

const root = mkdtempSync(join(tmpdir(), "ct-board-critique-"));
const project = join(root, "projects", "ledgerly");
const dir = join(project, ".continuity", "boards", "sample");
const marker = "PRIVATE reviewer note 😀\n";
let reviewBoard: typeof import("../src/cli/lib/board-critique.js").reviewBoard;
let critiqueStatus: typeof import("../src/cli/lib/board-critique.js").critiqueStatus;
let view: BoardArtifact["view"];
let a: BoardArtifact;
const key = () => randomBytes(32).toString("hex");

// Supply tiny test images in place of launching Chrome. The production assertion
// checks the browser's real manifest and the complete source tree.
vi.mock("../src/cli/lib/board-artifact.js", () => ({ assertCurrent: vi.fn() }));

beforeAll(async () => {
  vi.stubEnv("CT_ROOT", root);
  vi.stubEnv("CT_BOARD_REVIEW_DIR", undefined);
  cpSync("tests/fixtures/ledgerly", project, { recursive: true });
  mkdirSync(dir, { recursive: true });
  await sharp(
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="20" fill="blue"/></svg>'),
  )
    .png()
    .toFile(join(dir, "draw.png"));
  await sharp({ create: { width: 100, height: 100, channels: 3, background: "white" } })
    .png()
    .toFile(join(dir, "blank.png"));
  ({ reviewBoard, critiqueStatus } = await import("../src/cli/lib/board-critique.js"));
  const { parseStoryboard } = await import("../src/spec/storyboard.js");
  const { parseBoard, resolveBoard } = await import("../src/spec/board.js");
  const read = (file: string) => JSON.parse(readFileSync(join(project, file), "utf8"));
  const film = parseStoryboard(read("storyboard.json")),
    plan = parseBoard(read("board/board.json"));
  if (!film.ok || !plan.ok) throw Error("Invalid test fixture");
  const board = resolveBoard(film.value, plan.value, { master: "16:9", art: (f) => f });
  view = { aspect: "16:9", storyboard: film.value, board };
}, 60_000);

beforeEach(() => {
  const panels = structuredClone(view.board.panels).map((p) => ({ ...p, picture: "Drawn", images: p.poses.map(() => "draw.png") }));
  a = { slug: "ledgerly", id: "sample", dir, view, panels, digest: key() };
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const review = () => ({
  version: 1,
  project: a.slug,
  digest: a.digest,
  independent: true,
  viewed: true,
  story: marker,
  originality: "The slider makes the counterfactual tangible.",
  keep: "Keep both forecasts visible.",
  disposition: "present",
  panels: a.panels.map((p) => ({
    panel: p.id,
    frame: p.builtFrame ?? p.poses[0]?.frame ?? p.from,
    observation: p.id + " reads clearly.",
    severity: "keep",
    change: "",
  })),
});

it("prepares pictured frame references and concrete phone, timing, crop and cue warnings without manufacturing a critic", async () => {
  const p = a.panels[0];
  p.poses[0].items.ask.box[0] = 0;
  p.poses[1].items.ask.copy = "A".repeat(90);
  p.sound[0].frame = p.to + 1;
  p.focus = "missing";
  const packet = await reviewBoard(a);
  expect(packet.template).toMatchObject({ independent: false, viewed: false, digest: a.digest, disposition: null });
  expect(packet.panels[0].imageFrames).toEqual([0, 96]);
  expect(packet.panels[0].images[0]).toBe(join(dir, "draw.png"));
  expect(packet.diagnostics.filter((d) => d.panel === p.id).map((d) => d.rule)).toEqual(
    expect.arrayContaining(["phone", "safe", "read-time", "cue", "focus"]),
  );
  expect(packet.status.ready).toBe(false);
  await expect(reviewBoard(a, JSON.stringify(packet.template))).rejects.toThrow("incomplete");
});

it("keeps every written review private and blocks a stale or damaged latest review", async () => {
  const c = review();
  const first = await reviewBoard(a, JSON.stringify(c));
  expect(first.status).toMatchObject({ ready: true, blockers: [], disposition: "present" });
  expect(first.status.review).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(first)).not.toContain("PRIVATE");
  expect(JSON.parse(readFileSync(first.saved!, "utf8")).critique).toEqual(c);
  expect(existsSync(join(project, ".continuity", "state.json"))).toBe(false);
  c.disposition = "revise";
  Object.assign(c.panels[1], { severity: "blocker", observation: marker, change: "Increase the label size." });
  const next = await reviewBoard(a, JSON.stringify(c));
  expect(next.saved).not.toBe(first.saved);
  expect(next.status.review).not.toBe(first.status.review);
  expect(next.status.ready).toBe(false);
  expect(next.status.blockers).toEqual(["Revise five-more at frame 150."]);
  expect(JSON.stringify(next)).not.toContain("PRIVATE");
  expect(critiqueStatus({ ...a, digest: key() }).review).toBeNull();
  writeFileSync(next.saved!, "{");
  expect(critiqueStatus(a)).toMatchObject({ ready: false, review: null });
  expect(JSON.parse(readFileSync(first.saved!, "utf8")).critique.disposition).toBe("present");
});

it("refuses false declarations, stale scope, bad evidence references, missing prose and inconsistent recommendations", async () => {
  const c = review(),
    [one, two, last] = c.panels;
  const alter = (changes: object) => [{ ...one, ...changes }, two, last];
  for (const patch of [
    { approved: true },
    { independent: false },
    { viewed: false },
    { project: "other" },
    { digest: key() },
    { story: "  " },
    { panels: [one, two] },
    { panels: [one, one, last] },
    { panels: alter({ panel: "unknown" }) },
    { panels: alter({ frame: 1 }) },
    { panels: alter({ observation: " " }) },
    { panels: alter({ severity: "warning" }) },
    { disposition: "revise" },
    { panels: alter({ severity: "blocker", change: "Fix framing" }) },
  ])
    await expect(reviewBoard(a, JSON.stringify({ ...c, ...patch }))).rejects.toThrow();
  await expect(reviewBoard(a, '{"PRIVATE"')).rejects.toThrow(/^The critique must be/);
  expect(critiqueStatus(a).review).toBeNull();
});

it("prevents a present recommendation for missing, rough or entirely blank panels", async () => {
  a.panels[0].images = [];
  a.panels[1].picture = "Rough position";
  a.panels[2].images = ["blank.png"];
  const packet = await reviewBoard(a);
  expect(packet.diagnostics.map((d) => d.rule)).toEqual(["picture", "picture", "blank"]);
  const c = review();
  await expect(reviewBoard(a, JSON.stringify(c))).rejects.toThrow("unusable evidence");
  c.disposition = "revise";
  for (const p of c.panels) Object.assign(p, { severity: "blocker", change: "Add a composition." });
  expect((await reviewBoard(a, JSON.stringify(c))).status.blockers).toHaveLength(3);
});

it("judges the captured frame instead of rough positions and permits a deliberate flat opening pose", async () => {
  Object.assign(a.panels[0], { picture: "Built frame", status: "rough", images: ["draw.png"], builtFrame: 112 });
  a.panels[1].images[0] = "blank.png";
  const packet = await reviewBoard(a, JSON.stringify(review()));
  expect(packet.panels[0].imageFrames).toEqual([112]);
  expect(packet.status.ready).toBe(true);
  expect(packet.diagnostics.filter((d) => d.panel === a.panels[0].id)).toEqual([]);
  expect(packet.diagnostics).toContainEqual(expect.objectContaining({ rule: "hold", frame: 150 }));
});

it("refuses linked private directories and Git-visible destinations", async () => {
  const folder = join(project, ".continuity", "board-critiques", a.digest);
  mkdirSync(dirname(folder), { recursive: true });
  symlinkSync(root, folder, "dir");
  await expect(reviewBoard(a, JSON.stringify(review()))).rejects.toThrow("real directories");
  expect(existsSync(join(root, "1.json"))).toBe(false);
  a.digest = key();
  execFileSync("git", ["init", "-q"], { cwd: root });
  try {
    await expect(reviewBoard(a, JSON.stringify(review()))).rejects.toThrow("ignored by Git");
    expect(critiqueStatus(a).review).toBeNull();
    writeFileSync(join(root, ".gitignore"), "projects/*/.continuity/\n");
    const accepted = await reviewBoard(a, JSON.stringify(review()));
    expect(accepted.status.ready).toBe(true);
    execFileSync("git", ["add", "-f", accepted.saved!], { cwd: root });
    expect(critiqueStatus(a).ready).toBe(false);
  } finally {
    rmSync(join(root, ".git"), { recursive: true, force: true });
  }
});

it("can keep the full written review outside the workspace without copying it locally", async () => {
  const alternate = mkdtempSync(join(tmpdir(), "ct-critiques-"));
  vi.stubEnv("CT_BOARD_REVIEW_DIR", alternate);
  try {
    const packet = await reviewBoard(a, JSON.stringify(review()));
    expect(packet.saved).toBe(join(alternate, "ledgerly.board-critiques", a.digest, "1.json"));
    expect(critiqueStatus(a).ready).toBe(true);
    expect(existsSync(join(project, ".continuity", "board-critiques", a.digest))).toBe(false);
  } finally {
    vi.stubEnv("CT_BOARD_REVIEW_DIR", undefined);
    rmSync(alternate, { recursive: true, force: true });
  }
});

it("rechecks the board after inspection and leaves no new review if it changed", async () => {
  const { assertCurrent } = await import("../src/cli/lib/board-artifact.js");
  vi.mocked(assertCurrent).mockImplementationOnce(() => {
    throw Error("Changed during review");
  });
  await expect(reviewBoard(a, JSON.stringify(review()))).rejects.toThrow("Changed during review");
  expect(critiqueStatus(a).review).toBeNull();
});
