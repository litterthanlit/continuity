/**
 * `ct score` review records against a throwaway repo. The work root is fixed when src/paths.ts is
 * first imported, so CT_ROOT is set before the store is imported: do not add a static import of
 * anything under src/.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
let root: string;
let store: typeof import("../src/cli/lib/store.js");
let review: typeof import("../src/cli/lib/review.js");
let sourceHash: typeof import("../src/build/hash.js").sourceHash;
const previousRoot = process.env.CT_ROOT;
const reviews = () => import("../src/cli/lib/reviews.js");

const file = (slug: string, ...p: string[]) => join(root, "projects", slug, ...p);
const stateText = (slug: string) => readFileSync(file(slug, ".continuity", "state.json"), "utf8");
const reviewNames = (slug: string, n = 1) => {
  const dir = join(store.iterationDir(slug, n), "reviews");
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};
const readReview = (slug: string, id: string, n = 1) => JSON.parse(readFileSync(join(store.iterationDir(slug, n), "reviews", id + ".json"), "utf8"));

/** A project with one checked iteration. */
function project(slug: string) {
  mkdirSync(file(slug, "scenes"), { recursive: true });
  writeFileSync(file(slug, "storyboard.json"), "{}");
  writeFileSync(file(slug, "scenes", "a.tsx"), "export default 1;\n");
  writeFileSync(file(slug, "brief.md"), "one");
  store.recordCheck(slug, sourceHash(slug).combined, []);
}

/** The fields of a command's result these tests read. */
interface Result {
  iteration: number;
  review: string;
  critique: string | null;
  critiqueGaps: string[];
  iterations: { reviews: { id: string; standing: string; file: string | null; critiqueGaps: string[]; critiqueProblem?: string }[]; damagedReviews: string[] }[];
}

let runs = 0;
let tables = 0;
function ct(args: string[], { env, stdin }: { env?: NodeJS.ProcessEnv; stdin?: { text: string; after?: number } } = {}): Promise<{ code: number | null; out: string; result: Result }> {
  const resultFile = join(root, `result-${++runs}.json`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(pkg, "bin", "ct.mjs"), ...args], { cwd: root, env: { ...process.env, CT_ROOT: root, CT_RESULT_FILE: resultFile, ...env } });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", reject);
    if (stdin) {
      child.stdin.on("error", () => {});
      setTimeout(() => child.stdin.end(stdin.text), stdin.after ?? 0);
    }
    child.on("close", (code) => resolve({ code, out, result: existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, "utf8")) : undefined }));
  });
}
const marks = (slug: string, n: number) => ["score", slug, ...["intent", "composition", "typography", "temporal", "craft"].map((a) => `--${a}=${n}`)];
const score = (slug: string, n: number, ...more: string[]) => ct([...marks(slug, n), ...more]);
const pipe = (slug: string, text: string, after?: number) => ct([...marks(slug, 4), "--file", "-"], { stdin: { text, after } });

/** Preloaded into a child: it leaves a file named after its pid once it has found the state lock taken. */
const LOCK_WITNESS = `
const fs = require("node:fs");
const open = fs.openSync;
fs.openSync = (path, ...rest) => {
  try {
    return open(path, ...rest);
  } catch (e) {
    if (String(path).endsWith("state.lock")) fs.writeFileSync(require("node:path").join(process.env.CT_WAITING, String(process.pid)), "");
    throw e;
  }
};
require("node:module").syncBuiltinESMExports();
`;

/** A second iteration: the scene changes and is checked again. */
function recheck(slug: string, source: string) {
  writeFileSync(file(slug, "scenes", "a.tsx"), source);
  store.recordCheck(slug, sourceHash(slug).combined, []);
}

/** A render with the evidence `ct review` leaves for it. */
function rendered(slug: string, draft: boolean, n = 1) {
  const dir = store.iterationDir(slug, n);
  const name = draft ? "render-draft.mp4" : "render.mp4";
  const video = join(dir, name);
  writeFileSync(video, `bytes of ${name}`);
  const digest = review.digest(video);
  const hash = store.readState(slug).iterations[n - 1].hash;
  writeFileSync(join(dir, "review.json"), JSON.stringify({ hash, editorial: review.editorialHash(slug), video: name, digest, audio: { present: false } }));
  store.updateIteration(slug, n, { render: { file: relative(root, video), draft, at: "", digest } });
  return digest;
}

const standings = async (slug: string) => (await ct(["status", slug])).result.iterations[0].reviews.map((r) => r.standing);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ct-reviews-"));
  writeFileSync(join(root, "continuity.json"), "{}");
  process.env.CT_ROOT = root;
  const paths = await import("../src/paths.js");
  expect(paths.PROJECTS_DIR).toBe(join(root, "projects"));
  store = await import("../src/cli/lib/store.js");
  review = await import("../src/cli/lib/review.js");
  ({ sourceHash } = await import("../src/build/hash.js"));
}, 60_000);

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

describe("ct score", () => {
  it("a missing critique file changes nothing", async () => {
    project("missing");
    expect((await score("missing", 4)).code).toBe(0);
    const before = stateText("missing");
    const blank = join(root, "blank.md");
    writeFileSync(blank, " \n");
    for (const more of [["--file", "nope.md"], ["--file", blank], ["--file", blank, "--critique", "x"]]) {
      const r = await score("missing", 1, ...more);
      expect(stateText("missing"), more.join(" ")).toBe(before);
      expect(r.code, r.out).toBe(2);
    }
    expect(reviewNames("missing")).toEqual(["001.json"]);
  }, 60_000);

  it("a second review leaves the first readable", async () => {
    project("two");
    const first = join(root, "first.md");
    writeFileSync(first, "first critique\n");
    expect((await score("two", 3, "--file", first)).code).toBe(0);
    const second = await score("two", 4, "--critique", "second critique");
    expect(second.result).toMatchObject({ review: "002", critique: join(store.iterationDir("two", 1), "reviews", "002.md"), best: 1 });
    expect(reviewNames("two")).toEqual(["001.json", "001.md", "002.json", "002.md"]);
    expect(readFileSync(join(store.iterationDir("two", 1), "reviews", "001.md"), "utf8")).toBe("first critique\n");
    expect((await reviews()).latestCritique("two", 1)).toBe("second critique\n");
    expect(readReview("two", "001").scores.mean).toBe(3);
    expect(store.readState("two").iterations[0].scores!.mean).toBe(4);
  }, 60_000);

  it("a review without a critique does not borrow the last one's", async () => {
    project("borrow");
    await score("borrow", 4, "--critique", "about the first", "--note", "kept");
    const r = await score("borrow", 3);
    expect(r.result.critique).toBeNull();
    expect((await reviews()).latestCritique("borrow", 1)).toBeUndefined();
    expect(readReview("borrow", "002")).not.toHaveProperty("note");
    const s = store.readState("borrow");
    expect(s.iterations[0].note).toBe("kept");
    expect(s.best).toBeUndefined();
  }, 60_000);

  it("a score never lands on sources nobody checked", async () => {
    project("edited");
    writeFileSync(file("edited", "scenes", "a.tsx"), "export default 2;\n");
    const before = stateText("edited");
    const r = await score("edited", 4);
    expect(store.readState("edited").iterations).toHaveLength(1);
    expect(stateText("edited")).toBe(before);
    expect(r.code).toBe(2);
    expect(r.out).toContain("the sources changed since iteration 1 was recorded");
    expect((await score("edited", 4, "--iteration", "2")).code).toBe(2);
    const named = await score("edited", 4, "--iteration", "1");
    expect(named.code, named.out).toBe(0);
    expect(named.result.iteration).toBe(1);
    expect(readReview("edited", "001")).toMatchObject({ iteration: 1, hash: store.readState("edited").iterations[0].hash });

    mkdirSync(file("unchecked", "scenes"), { recursive: true });
    const none = await score("unchecked", 4);
    expect(none.code).toBe(2);
    expect(none.out).toContain("nothing has been checked yet. Run ct check first");
    expect(store.readState("unchecked").iterations).toHaveLength(0);
  }, 60_000);

  it("draft and final reviews of one version are both kept", async () => {
    project("cuts");
    await score("cuts", 3);
    expect(await standings("cuts")).toEqual(["no video reviewed"]);
    const draft = rendered("cuts", true);
    await score("cuts", 4);
    expect(await standings("cuts")).toEqual(["superseded", "current"]);
    const final = rendered("cuts", false);
    expect(await standings("cuts")).toEqual(["superseded", "earlier cut"]);
    await score("cuts", 5, "--playback", "full");
    expect(readReview("cuts", "002").cut).toMatchObject({ draft: true, digest: draft });
    expect(readReview("cuts", "002")).not.toHaveProperty("playback");
    expect(readReview("cuts", "003")).toMatchObject({ playback: "full", cut: { draft: false, digest: final } });
    expect(await standings("cuts")).toEqual(["superseded", "superseded", "current"]);
    const status = await ct(["status", "cuts"]);
    expect(status.out).toContain("review 003 · mean 5 · final · current");
    expect(status.result.iterations[0].reviews[2].file).toBeNull();
    writeFileSync(file("cuts", "scenes", "a.tsx"), "export default 2;\n");
    expect(await standings("cuts")).toEqual(["superseded", "superseded", "earlier cut"]);
  }, 60_000);

  it("changing the brief makes a review say so", async () => {
    project("brief");
    rendered("brief", false);
    await score("brief", 4);
    expect(await standings("brief")).toEqual(["current"]);
    writeFileSync(file("brief", "brief.md"), "two");
    expect(await standings("brief")).toEqual(["brief changed"]);
    expect((await score("brief", 4, "--playback", "full")).code).toBe(2);
    expect(reviewNames("brief")).toEqual(["001.json"]);
  }, 60_000);

  it("a numbered record must match its own file, iteration and source hash", async () => {
    const slug = "identity";
    project(slug);
    const { addReview, readReviews, latestCritique } = await reviews();
    const [it] = store.readState(slug).iterations;
    const record = { at: it.createdAt, iteration: it.n, hash: it.hash, scores: { mean: 4 } };
    addReview(slug, 1, record, "older");
    const newest = addReview(slug, 1, record, "newest");
    const dir = join(store.iterationDir(slug, 1), "reviews");
    writeFileSync(join(dir, "..", "critique.md"), "legacy");
    expect(latestCritique(slug, 1)).toBe("newest");
    for (const change of [{ id: "001" }, { iteration: 2 }, { hash: "other" }, { critique: "001.md" }, { critique: "../critique.md" }]) {
      writeFileSync(join(dir, "002.json"), JSON.stringify({ ...newest, ...change }));
      expect(readReviews(slug, 1)).toMatchObject({ damaged: ["002"], latest: undefined });
      expect(latestCritique(slug, 1)).toBeUndefined();
    }
    writeFileSync(join(dir, "002.json"), JSON.stringify(newest));
    rmSync(join(dir, "002.md"));
    symlinkSync("001.md", join(dir, "002.md"));
    expect(latestCritique(slug, 1)).toBeUndefined();
  });

  it("standing verifies both the reviewed media and a separate delivery copy", async () => {
    const slug = "bytes";
    project(slug);
    const digest = rendered(slug, false);
    const { addReview, standing } = await reviews();
    const [it] = store.readState(slug).iterations;
    const video = join(store.iterationDir(slug, 1), "render.mp4");
    const bytes = readFileSync(video);
    const cut = { digest, editorial: review.editorialHash(slug), draft: false };
    const r = addReview(slug, 1, { at: it.createdAt, iteration: it.n, hash: it.hash, scores: { mean: 4 }, cut });
    const check = () => standing(slug, r, it, true);
    expect(check()).toBe("current");
    writeFileSync(video, "other video");
    expect(check()).toBe("earlier cut");
    rmSync(video);
    expect(check()).toBe("earlier cut");
    writeFileSync(video, bytes);
    const delivery = join(root, "delivered.mp4");
    it.render!.file = relative(root, delivery);
    writeFileSync(delivery, bytes);
    expect(check()).toBe("current");
    writeFileSync(delivery, "edited");
    expect(check()).toBe("earlier cut");
    rmSync(delivery);
    expect(check()).toBe("earlier cut");
    it.render!.file = relative(root, video);
    writeFileSync(join(store.iterationDir(slug, 1), "review.json"), "{");
    expect(check()).toBe("earlier cut");
  });

  // Both renders can have the same bytes, so only the record says which one is the cut now.
  it("a draft's review does not stand for a final render with the same bytes", async () => {
    const slug = "samebytes";
    project(slug);
    const digest = rendered(slug, true);
    const { addReview, standing } = await reviews();
    const [it] = store.readState(slug).iterations;
    const cut = { digest, editorial: review.editorialHash(slug), draft: true };
    const r = addReview(slug, 1, { at: it.createdAt, iteration: it.n, hash: it.hash, scores: { mean: 4 }, cut });
    expect(standing(slug, r, it, true)).toBe("current");
    const final = join(store.iterationDir(slug, 1), "render.mp4");
    writeFileSync(final, readFileSync(join(store.iterationDir(slug, 1), "render-draft.mp4")));
    it.render = { file: relative(root, final), draft: false, at: "", digest };
    expect(standing(slug, r, it, true)).toBe("earlier cut");
  });

  it("an old iteration's critique.md is still read", async () => {
    project("legacy");
    writeFileSync(join(store.iterationDir("legacy", 1), "critique.md"), "from before\n");
    const { latestCritique, listReviews } = await reviews();
    expect(listReviews("legacy", 1)).toEqual([]);
    expect(latestCritique("legacy", 1)).toBe("from before\n");
  });

  it("an orphaned critique does not block the next id", async () => {
    project("orphan");
    mkdirSync(join(store.iterationDir("orphan", 1), "reviews"));
    writeFileSync(join(store.iterationDir("orphan", 1), "reviews", "001.md"), "crashed before its record\n");
    const r = await score("orphan", 4, "--critique", "next");
    expect(r.result?.review, r.out).toBe("002");
    expect((await reviews()).listReviews("orphan", 1).map((x) => x.id)).toEqual(["002"]);
  }, 60_000);

  it("reviews saved at once are all kept", async () => {
    project("parallel");
    const hook = join(root, "lock-witness.cjs");
    const waiting = join(root, "waiting");
    writeFileSync(hook, LOCK_WITNESS);
    mkdirSync(waiting);
    const lock = file("parallel", ".continuity", "state.lock");
    writeFileSync(lock, "", { flag: "wx" });
    let exited = 0;
    const running = Array.from({ length: 8 }, (_, i) =>
      ct([...marks("parallel", 4), "--critique", `critique ${i}`], { env: { NODE_OPTIONS: `--require=${hook}`, CT_WAITING: waiting } }).finally(() => exited++),
    );
    try {
      // Until all eight are queued on the lock, or one got past it.
      while (readdirSync(waiting).length < 8 && !exited) {
        utimesSync(lock, new Date(), new Date()); // a lock 30 s old is taken for abandoned
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(reviewNames("parallel")).toEqual([]);
      expect(exited).toBe(0);
    } finally {
      rmSync(lock, { force: true });
      await Promise.allSettled(running); // no child may outlive a failed assertion
    }
    const all = await Promise.all(running);
    for (const r of all) expect(r.code, r.out).toBe(0);
    const { listReviews } = await reviews();
    const ids = ["001", "002", "003", "004", "005", "006", "007", "008"];
    expect(listReviews("parallel", 1).map((x) => x.id)).toEqual(ids);
    expect(all.map((r) => r.result.review).sort()).toEqual(ids);
    all.forEach((r, i) => expect(readFileSync(r.result.critique!, "utf8")).toBe(`critique ${i}\n`));
    expect(() => JSON.parse(stateText("parallel"))).not.toThrow();
  }, 90_000);

  it("a write that fails part way leaves no half record, and no record is ever replaced", async () => {
    project("crash");
    const fs = await import("node:fs");
    const dir = join(store.iterationDir("crash", 1), "reviews");
    let failOn = "";
    let listed: typeof fs.readdirSync | (() => string[]) = fs.readdirSync;
    vi.resetModules();
    vi.doMock("node:fs", () => ({
      ...fs,
      readdirSync: (...args: Parameters<typeof fs.readdirSync>) => (listed as typeof fs.readdirSync)(...args),
      writeFileSync: (path: string, data: string, options?: object) => {
        if (!failOn || !data.includes(failOn)) return fs.writeFileSync(path, data, options);
        fs.writeFileSync(path, data.slice(0, 5), options);
        throw new Error("disk full");
      },
    }));
    try {
      const { addReview } = await reviews();
      const record = { at: "", iteration: 1, hash: "h", scores: { mean: 4 } };
      for (const [marker, left] of [["the critique", []], ['"hash"', ["001.md"]]] as const) {
        failOn = marker;
        expect(() => addReview("crash", 1, record, "the critique")).toThrow("disk full");
        expect(readdirSync(dir).sort(), marker).toEqual(left);
        rmSync(dir, { recursive: true, force: true });
      }
      failOn = "";
      addReview("crash", 1, record);
      const saved = readFileSync(join(dir, "001.json"), "utf8");
      listed = () => [];
      expect(() => addReview("crash", 1, { ...record, hash: "other" })).toThrow("EEXIST");
      expect(readFileSync(join(dir, "001.json"), "utf8")).toBe(saved);
      expect(fs.readdirSync(dir)).toEqual(["001.json"]);
    } finally {
      vi.doUnmock("node:fs");
      vi.resetModules();
    }
  });

  it("status and private notes distinguish unreadable and missing critique files", async () => {
    const slug = "problems";
    project(slug);
    const { addReview, findLatestCritique } = await reviews();
    const [it] = store.readState(slug).iterations;
    const record = { at: it.createdAt, iteration: it.n, hash: it.hash, scores: { mean: 4 } };
    addReview(slug, 1, record, "older");
    addReview(slug, 1, record, "newer");
    const dir = join(store.iterationDir(slug, 1), "reviews");
    rmSync(join(dir, "001.md"));
    rmSync(join(dir, "002.md"));
    mkdirSync(join(dir, "002.md"));
    const status = await ct(["status", slug]);
    expect(status.code, status.out).toBe(0);
    expect(status.out).toContain("review 001: its critique file is missing");
    expect(status.out).toContain("review 002: its critique cannot be read");
    const { privateReview } = await import("../src/cli/lib/report.js");
    const lost = findLatestCritique(slug, 1);
    expect(lost).toEqual({ review: "002", problem: "unreadable" });
    const text = privateReview({ slug, iteration: 1, verdicts: [], lost: { review: lost.review, problem: lost.problem! } });
    expect(text).toContain("The critique of the latest review (002) cannot be read");
    expect(text).not.toContain("No critique was saved");
  }, 90_000);

  it("a temp file left by a killed process is neither counted nor listed", async () => {
    project("leftover");
    const dir = join(store.iterationDir("leftover", 1), "reviews");
    mkdirSync(dir);
    writeFileSync(join(dir, ".tmp-abc-007.json"), "{");
    const r = await score("leftover", 4);
    expect(r.result?.review, r.out).toBe("001");
    expect((await ct(["status", "leftover"])).result.iterations[0].damagedReviews).toEqual([]);
  }, 60_000);

  it("a damaged record is left out and named, and its id is not used again", async () => {
    project("damaged");
    await score("damaged", 4, "--critique", "first");
    await score("damaged", 4, "--critique", "second");
    const second = join(store.iterationDir("damaged", 1), "reviews", "002.json");
    const cut = readFileSync(second, "utf8").slice(0, 20);
    writeFileSync(second, cut);
    const { listReviews, latestCritique } = await reviews();
    expect(listReviews("damaged", 1).map((x) => x.id)).toEqual(["001"]);
    expect(latestCritique("damaged", 1)).toBeUndefined();
    const status = await ct(["status", "damaged"]);
    expect(status.code, status.out).toBe(0);
    expect(status.out).toContain("review 002 is unreadable and was left out");
    expect(status.result.iterations[0].damagedReviews).toEqual(["002"]);
    expect(status.result.iterations[0].reviews.map((x) => [x.id, x.standing])).toEqual([["001", "superseded"]]);
    const next = await score("damaged", 4, "--critique", "third");
    expect(next.result?.review, next.out).toBe("003");
    expect(readFileSync(second, "utf8")).toBe(cut);
    expect(latestCritique("damaged", 1)).toBe("third\n");
  }, 90_000);

  it("after an undo the score lands on the iteration that matches the sources, not the last one", async () => {
    project("undo");
    recheck("undo", "export default 2;\n");
    writeFileSync(file("undo", "scenes", "a.tsx"), "export default 1;\n");
    const r = await score("undo", 4);
    expect(r.result.iteration, r.out).toBe(1);
    expect(r.out).not.toContain("Run ct release");
    expect(r.out).toContain("ct release signs off only the latest iteration (#2)");
    const last = await score("undo", 4, "--iteration", "2");
    expect(last.out).toContain("Run ct release");
  }, 60_000);

  it("a named iteration's playback is checked against its own evidence", async () => {
    project("older");
    rendered("older", false);
    recheck("older", "export default 2;\n");
    const r = await score("older", 4, "--iteration", "1", "--playback", "full");
    expect(r.code, r.out).toBe(0);
    expect(store.readState("older").iterations[0].review).toMatchObject({ playback: "full" });
  }, 60_000);

  it("a new score clears the sign-off and any playback it did not repeat", async () => {
    project("cleared");
    const digest = rendered("cleared", false);
    await score("cleared", 4, "--playback", "full");
    store.updateIteration("cleared", 1, { release: { digest, editorial: "", at: "" } });
    await score("cleared", 4);
    const [it] = store.readState("cleared").iterations;
    expect(it.release).toBeUndefined();
    expect(it.review).toBeUndefined();
  }, 60_000);

  it("a version whose gate has errors is not marked best", async () => {
    project("failing");
    store.recordCheck("failing", sourceHash("failing").combined, [{ source: "lint", rule: "read-time", severity: "error", message: "x" }]);
    const r = await score("failing", 5);
    expect(r.code, r.out).toBe(0);
    expect(store.readState("failing").best).toBeUndefined();
  }, 60_000);

  it("playback is refused when the reviewed video is not the recorded render", async () => {
    project("stale");
    rendered("stale", false);
    store.updateIteration("stale", 1, { render: { file: "out/other.mp4", draft: false, at: "", digest: "other" } });
    const r = await score("stale", 4, "--playback", "full");
    expect(r.code, r.out).toBe(2);
    expect(reviewNames("stale")).toEqual([]);
  }, 60_000);

  it("a record of the wrong shape, or one that cannot be read, is damaged like a broken file", async () => {
    project("shapes");
    await score("shapes", 4, "--critique", "good");
    const dir = join(store.iterationDir("shapes", 1), "reviews");
    const good = { id: "x", scores: { mean: 4 }, critique: null };
    const bad = ["null", "{}", "[]", "42", JSON.stringify({ ...good, scores: null }), JSON.stringify({ ...good, critique: 5 })];
    bad.forEach((text, i) => writeFileSync(join(dir, `00${i + 2}.json`), text));
    mkdirSync(join(dir, "008.json"));
    symlinkSync("009.json", join(dir, "009.json")); // a link to itself: unreadable even as root
    const ids = ["002", "003", "004", "005", "006", "007", "008", "009"];
    const status = await ct(["status", "shapes"]);
    expect(status.code, status.out).toBe(0);
    expect(status.result.iterations[0].damagedReviews).toEqual(ids);
    expect(status.result.iterations[0].reviews.map((x) => x.id)).toEqual(["001"]);
    expect((await reviews()).latestCritique("shapes", 1)).toBeUndefined();
    const next = await score("shapes", 4);
    expect(next.result?.review, next.out).toBe("010");
  }, 60_000);

  it("a disk without hard links still takes reviews, and never overwrites one", async () => {
    project("linkless");
    const fs = await import("node:fs");
    const dir = join(store.iterationDir("linkless", 1), "reviews");
    let code = "";
    let listed: typeof fs.readdirSync | (() => string[]) = fs.readdirSync;
    vi.resetModules();
    vi.doMock("node:fs", () => ({
      ...fs,
      readdirSync: (...args: Parameters<typeof fs.readdirSync>) => (listed as typeof fs.readdirSync)(...args),
      linkSync: () => {
        throw Object.assign(new Error(`${code}: link`), { code });
      },
    }));
    try {
      const { addReview } = await reviews();
      const record = { at: "", iteration: 1, hash: "h", scores: { mean: 4 } };
      for (code of ["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]) addReview("linkless", 1, record, code);
      expect(fs.readdirSync(dir).sort()).toEqual([1, 2, 3, 4].flatMap((n) => [`00${n}.json`, `00${n}.md`]));
      expect(readFileSync(join(dir, "004.md"), "utf8")).toBe("ENOSYS");
      const saved = readFileSync(join(dir, "001.json"), "utf8");
      listed = () => [];
      expect(() => addReview("linkless", 1, { ...record, hash: "other" })).toThrow("EEXIST");
      expect(readFileSync(join(dir, "001.json"), "utf8")).toBe(saved);
      listed = fs.readdirSync;
      code = "EACCES";
      expect(() => addReview("linkless", 1, record)).toThrow("EACCES");
      expect(fs.readdirSync(dir)).toHaveLength(8);
    } finally {
      vi.doUnmock("node:fs");
      vi.resetModules();
    }
  });

  it("a blank --critique is refused like a blank --file", async () => {
    project("spaces");
    const before = stateText("spaces");
    for (const text of [" \n\t", ""]) {
      const r = await score("spaces", 4, `--critique=${text}`);
      expect(r.code, r.out).toBe(2);
    }
    expect(stateText("spaces")).toBe(before);
    expect(reviewNames("spaces")).toEqual([]);
  }, 60_000);

  it("a critique piped in is stored exactly", async () => {
    project("piped");
    const body = "Scores: intent 4\r\n\nRun `npx ct check` in $HOME/$(pwd) — \"quoted\" and 'single'.\n\n  indented\\n stays\n\n";
    // Written late, so the command is already waiting when the words arrive.
    const r = await pipe("piped", body, 3000);
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(r.result.critique!).equals(Buffer.from(body, "utf8"))).toBe(true);
  }, 60_000);

  it("blank stdin is refused and changes nothing", async () => {
    project("silent");
    const before = stateText("silent");
    for (const text of ["", " \n\t\n"]) {
      const r = await pipe("silent", text);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("--file - is blank");
    }
    expect(stateText("silent")).toBe(before);
    expect(reviewNames("silent")).toEqual([]);
  }, 60_000);

  it("gaps name what a thin critique lacks", async () => {
    const { critiqueGaps } = await reviews();
    const all = ["no timecodes", "no strongest moment", "nothing to keep"];
    const full = `Scores: intent 4 · composition 3 · typography 4 · temporal 3 · craft 3   (mean 3.4)
Strongest moment: hook.headline @00:01.20 — lands alone, so the line is read once.
Top fixes:
1. [temporal] proof @00:06.10 — two springs.
Keep (don't touch): the carry into the end card
`;
    const table: [string | undefined, string[]][] = [
      [undefined, ["no critique"]],
      [" \n\t", ["no critique"]],
      ["Looks good.", all],
      ["the hook at 1:05 drags", ["no strongest moment", "nothing to keep"]],
      ["toast @ 6.1s pops", ["no strongest moment", "nothing to keep"]],
      ["scale 1.2s, a 16:9 frame", all],
      ["## Strongest moment: the portal\n- **keep**: the carry", ["no timecodes"]],
      ["The strongest part is one I would keep at 0:03.", ["no strongest moment", "nothing to keep"]],
      [full, []],
      [full.replace(/\n/g, "\r\n"), []],
    ];
    for (const [markdown, gaps] of table) expect(critiqueGaps(markdown), JSON.stringify(markdown)).toEqual(gaps);
  });

  it("a label is read however markdown dresses it, and prose is not one", async () => {
    const { critiqueGaps } = await reviews();
    const strongest = "Strongest moment: the carry @00:01.20";
    const keep = "Keep: the carry";
    for (const prefix of ["> ", "> > ", "1. ", "2) ", "_", "**_", "• ", "- [x] ", "- [ ] ", "✅ ", "✔️ ", "| ", "|**"]) {
      expect(critiqueGaps(`${strongest}\n${prefix}${keep}`), prefix).toEqual([]);
      expect(critiqueGaps(`${prefix}${strongest}\n${keep}`), prefix).toEqual([]);
    }
    expect(critiqueGaps(`${strongest}\n_Keep:_ the carry`)).toEqual([]);
    expect(critiqueGaps("| Strongest moment | the carry @00:01.20 |\n|---|---|\n| Keep | the carry |")).toEqual([]);
    for (const prose of ["I would keep going.", "Keepsake card at the end.", "strongestly worded", "The table | keep | is prose.", "1.5 keep"]) {
      expect(critiqueGaps(`${strongest}\n${prose}`), prose).toEqual(["nothing to keep"]);
    }
  });

  it("long runs of blank lines are read in little time, and a label is found on one line only", async () => {
    const { critiqueGaps } = await reviews();
    const blank = "\n".repeat(100_000);
    const start = Date.now();
    expect(critiqueGaps(`at 0:01${blank}Strongest moment: a${blank}Keep: b${blank}`)).toEqual([]);
    expect(critiqueGaps(`at 0:01${blank}`)).toEqual(["no strongest moment", "nothing to keep"]);
    // Well under a second when linear; a pattern that crossed lines took most of a minute.
    expect(Date.now() - start).toBeLessThan(5000);
  }, 120_000);

  it("a time is read in the ways a critic writes one", async () => {
    const { critiqueGaps } = await reviews();
    const rest = "Strongest moment: the carry\nKeep: it\n";
    for (const time of ["@1.2", "@ 1.2", "@1.2s", "@2–3s", "@2-3s", "at 1.2s", "At 12s", "at 2–3s", "(1.20s)", "(2–3s)", "00:01.20", "1:05"]) {
      expect(critiqueGaps(rest + `the toast ${time} pops`), time).toEqual([]);
    }
    for (const not of ["scale 1.2s", "a 16:9 frame", "exported @2x", "at 1.2 times the size", "that 1.2s", "(2 lines)", "me@3d.example", "at 200ms"]) {
      expect(critiqueGaps(rest + not), not).toEqual(["no timecodes"]);
    }
  });

  it("the format the critique skill shows is one the check accepts", async () => {
    const { critiqueGaps } = await reviews();
    const skill = readFileSync(join(pkg, "plugin", "skills", "critique", "SKILL.md"), "utf8");
    const sample = /^## Output format[^\n]*\n```\n([\s\S]*?)\n```$/m.exec(skill)![1];
    expect(critiqueGaps(sample)).toEqual([]);
    // Each label of the format counts by its own line, so a rename there shows here.
    expect(critiqueGaps(sample.replace(/^Strongest.*$/m, ""))).toEqual(["no strongest moment"]);
    expect(critiqueGaps(sample.replace(/^Keep.*$/m, ""))).toEqual(["nothing to keep"]);
  });

  it("a critique read from a terminal is refused", async () => {
    project("terminal");
    const before = stateText("terminal");
    const r = await ct([...marks("terminal", 4), "--file", "-"], { stdin: { text: "typed at a terminal\n" }, env: { NODE_OPTIONS: "--import=data:text/javascript,process.stdin.isTTY=true" } });
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("stdin is a terminal");
    expect(stateText("terminal")).toBe(before);
    expect(reviewNames("terminal")).toEqual([]);
  }, 60_000);

  /** A project with two checked iterations; #1 was reviewed with a critique, then #2 with one. */
  async function twice(slug: string) {
    project(slug);
    writeFileSync(file(slug, "scenes", "a.tsx"), "export default 2;\n");
    store.recordCheck(slug, sourceHash(slug).combined, []);
    await score(slug, 4, "--iteration", "1", "--critique", "about the first");
    await score(slug, 4, "--critique", "about the second");
  }
  const reviewFile = (slug: string, n: number, name: string) => join(store.iterationDir(slug, n), "reviews", name);
  const latestLine = async (slug: string) => {
    const r = await ct(["status", slug]);
    expect(r.code, r.out).toBe(0);
    return r.out.split("\n").filter((l) => l.includes("latest critique"));
  };

  it("after restore only the current cut can supply the next critique", async () => {
    const slug = "restored";
    const { addReview } = await reviews();
    const { status } = await import("../src/cli/commands/status.js");
    project(slug);
    for (const n of [1, 2]) {
      if (n === 2) recheck(slug, "export default 2;\n");
      const digest = rendered(slug, false, n);
      const hash = store.readState(slug).iterations[n - 1].hash;
      const cut = { digest, draft: false, editorial: review.editorialHash(slug) };
      addReview(slug, n, { iteration: n, hash, at: `2026-01-0${n}`, cut, scores: { mean: 4 } }, `Keep: cut ${n}\nStrongest moment: 00:01`);
    }
    const result = join(root, "restored-result.json");
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("CT_RESULT_FILE", result);
    async function check(current: number, expected: string | null, why?: string) {
      printed.mockClear();
      expect(await status.run({ _: [slug], flags: {} })).toBe(0);
      expect(JSON.parse(readFileSync(result, "utf8"))).toMatchObject({ current, currentCritique: expected });
      expect(printed).toHaveBeenCalledWith(`current critique: ${expected ? relative(root, expected) : `none — ${why}`}`);
    }
    try {
      const first = reviewFile(slug, 1, "001.md");
      const second = reviewFile(slug, 2, "001.md");
      await check(2, second);
      store.restoreIteration(slug, 1);
      await check(1, first);
      expect(printed).toHaveBeenCalledWith(`latest critique: ${relative(root, second)} (iteration #2)`);
      writeFileSync(file(slug, "brief.md"), "changed");
      await check(1, null, "review 001 of iteration #1 was made before the brief changed");
      writeFileSync(file(slug, "brief.md"), "one");
      writeFileSync(reviewFile(slug, 1, "002.json"), "{");
      await check(1, null, "review 002 of iteration #1 is unreadable");
      rmSync(reviewFile(slug, 1, "002.json"));
      rmSync(first);
      await check(1, null, "review 001 of iteration #1: its critique file is missing");
    } finally {
      vi.unstubAllEnvs();
      printed.mockRestore();
    }
  });

  const currentLine = async (slug: string) => {
    const r = await ct(["status", slug]);
    expect(r.code, r.out).toBe(0);
    return r.out.split("\n").find((l) => l.startsWith("current critique:"));
  };

  it("a restored cut keeps its critique after a check makes it a new iteration", async () => {
    const slug = "rechecked";
    const { addReview } = await reviews();
    project(slug);
    const add = (n: number, at: string, critique: string | undefined, draft?: boolean) => {
      const digest = draft === undefined ? undefined : rendered(slug, draft, n);
      const hash = store.readState(slug).iterations[n - 1].hash;
      const cut = digest === undefined ? undefined : { digest, draft: draft!, editorial: review.editorialHash(slug) };
      addReview(slug, n, { iteration: n, hash, at, cut, scores: { mean: 4 } }, critique);
    };
    add(1, "2026-01-01", "about the first", false);
    recheck(slug, "export default 2;\n");
    store.restoreIteration(slug, 1);
    recheck(slug, "export default 1;\n");
    expect(store.readState(slug).iterations).toHaveLength(3);
    const first = `current critique: ${relative(root, reviewFile(slug, 1, "001.md"))}`;
    expect(await currentLine(slug)).toBe(first);
    add(3, "2026-01-02", "no video judged");
    expect(await currentLine(slug)).toBe(first);
    add(3, "2026-01-03", "about the third", false);
    expect(await currentLine(slug)).toBe(`current critique: ${relative(root, reviewFile(slug, 3, "002.md"))}`);
    // A damaged newer record is not stood in for by an older iteration's review.
    writeFileSync(reviewFile(slug, 3, "003.json"), "{");
    expect(await currentLine(slug)).toBe("current critique: none — review 003 of iteration #3 is unreadable");
  }, 240_000);

  it("status says why there is no current critique", async () => {
    const slug = "whynone";
    project(slug);
    expect(await currentLine(slug)).toBe("current critique: none — this cut has not been reviewed");
    await score(slug, 4, "--critique", "judged without a video");
    expect(await currentLine(slug)).toBe("current critique: none — review 001 of iteration #1 judged no video");
    rendered(slug, false);
    await score(slug, 4);
    expect(await currentLine(slug)).toBe("current critique: none — review 002 of iteration #1 saved none");
    rendered(slug, true);
    expect(await currentLine(slug)).toBe("current critique: none — review 002 of iteration #1 does not match the video on disk");
    writeFileSync(file(slug, "scenes", "a.tsx"), "export default 9;\n");
    expect(await currentLine(slug)).toBe("current critique: none — the sources changed since the last iteration");
  }, 240_000);

  it("names the damaged record when the newest judged review is beside it", async () => {
    const slug = "damagedbeside";
    const { addReview } = await reviews();
    project(slug);
    recheck(slug, "export default 2;\n");
    recheck(slug, "export default 1;\n");
    for (const [n, at] of [[3, "2026-01-01"], [1, "2026-01-02"]] as const) {
      const digest = rendered(slug, false, n);
      const cut = { digest, draft: false, editorial: review.editorialHash(slug) };
      addReview(slug, n, { iteration: n, hash: store.readState(slug).iterations[n - 1].hash, at, cut, scores: { mean: 4 } }, "a critique");
    }
    writeFileSync(reviewFile(slug, 1, "002.json"), "{");
    expect(await currentLine(slug)).toBe("current critique: none — review 002 of iteration #1 is unreadable");
  }, 240_000);

  // What `ct render` leaves: a new render on the record, and no new `ct review` evidence.
  it("a restored cut's older critique does not come back after a final render", async () => {
    const slug = "finalrender";
    project(slug);
    rendered(slug, true);
    await score(slug, 4, "--critique", "the first draft");
    recheck(slug, "export default 2;\n");
    store.restoreIteration(slug, 1);
    recheck(slug, "export default 1;\n");
    rendered(slug, true, 3);
    await score(slug, 4, "--critique", "the third draft");
    expect(await currentLine(slug)).toContain("iterations/003/reviews/001.md");
    const final = join(store.iterationDir(slug, 3), "render.mp4");
    writeFileSync(final, "the final");
    store.updateIteration(slug, 3, { render: { file: relative(root, final), draft: false, at: "", digest: review.digest(final) } });
    expect(await currentLine(slug)).toBe("current critique: none — review 001 of iteration #3 does not match the video on disk");
  }, 240_000);

  it.each(["review.json", "render.mp4"])("says the video on disk does not match when %s is gone", async (name) => {
    const slug = `gone-${name.replace(".", "-")}`;
    project(slug);
    rendered(slug, false);
    await score(slug, 4, "--critique", "judged");
    rmSync(join(store.iterationDir(slug, 1), name));
    expect(await currentLine(slug)).toBe("current critique: none — review 001 of iteration #1 does not match the video on disk");
  }, 240_000);

  /**
   * Iterations #1 and #3 hold the same sources. Reviews are added in the order written: "1" or "3",
   * then what the review judged: the video on the record, another video, the video under an older
   * brief, or none. The answer is a review ("3:001") or the reason there is none.
   */
  it.each<[string, string]>([
    ["", "this cut has not been reviewed"],
    ["1:video", "1:001"],
    ["1:none", "review 001 of iteration #1 judged no video"],
    ["1:other", "review 001 of iteration #1 does not match the video on disk"],
    ["1:brief", "review 001 of iteration #1 was made before the brief changed"],
    ["1:video 1:video", "1:002"],
    ["1:other 1:video", "1:002"],
    ["1:video 1:other", "review 002 of iteration #1 does not match the video on disk"],
    ["1:video 1:brief", "review 002 of iteration #1 was made before the brief changed"],
    ["1:video 1:none", "review 001 of iteration #1 was superseded by a later review"],
    ["1:video 3:video", "3:001"],
    ["3:video 1:video", "1:001"],
    ["1:video 3:other", "review 001 of iteration #3 does not match the video on disk"],
    ["1:video 3:brief", "review 001 of iteration #3 was made before the brief changed"],
    ["3:video 1:other", "review 001 of iteration #1 does not match the video on disk"],
    ["1:other 3:video", "3:001"],
    ["1:brief 3:video", "3:001"],
    ["1:video 3:none", "1:001"],
    ["1:video 3:none 3:none", "1:001"],
    ["1:other 3:none", "review 001 of iteration #1 does not match the video on disk"],
    ["1:video 3:other 3:none", "review 001 of iteration #3 was superseded by a later review"],
    ["1:video 3:brief 3:none", "review 001 of iteration #3 was superseded by a later review"],
    ["1:video 3:video 3:none", "review 001 of iteration #3 was superseded by a later review"],
  ])("current critique after reviews %j: %s", async (reviewed, expected) => {
    const slug = `table-${++tables}`;
    const { addReview } = await reviews();
    const { status } = await import("../src/cli/commands/status.js");
    project(slug);
    recheck(slug, "export default 2;\n");
    recheck(slug, "export default 1;\n");
    const digests: Record<string, string> = { 1: rendered(slug, false, 1), 3: rendered(slug, false, 3) };
    reviewed.split(" ").filter(Boolean).forEach((entry, i) => {
      const [n, judged] = entry.split(":");
      const hash = store.readState(slug).iterations[Number(n) - 1].hash;
      const cut = judged === "none" ? undefined : { digest: judged === "other" ? "0".repeat(64) : digests[n], draft: false, editorial: judged === "brief" ? "older" : review.editorialHash(slug) };
      addReview(slug, Number(n), { iteration: Number(n), hash, at: `2026-01-${String(i + 1).padStart(2, "0")}`, cut, scores: { mean: 4 } }, "a critique");
    });
    const printed = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await status.run({ _: [slug], flags: {} })).toBe(0);
      const file = /^(\d):(\d+)$/.exec(expected);
      const line = file ? relative(root, reviewFile(slug, Number(file[1]), `${file[2]}.md`)) : `none — ${expected}`;
      expect(printed).toHaveBeenCalledWith(`current critique: ${line}`);
    } finally {
      printed.mockRestore();
    }
  });

  it("status prints where the latest critique is", async () => {
    await twice("where");
    const path = (n: number, id: string) => relative(root, reviewFile("where", n, id + ".md"));
    expect(await latestLine("where")).toEqual([`latest critique: ${path(2, "001")} (iteration #2)`]);
    // The newest one written, whichever iteration it judges.
    await score("where", 4, "--iteration", "1", "--critique", "about the first again");
    expect(await latestLine("where")).toEqual([`latest critique: ${path(1, "002")} (iteration #1)`]);
  }, 90_000);

  it("status never offers an older critique for a newest review that has none", async () => {
    await twice("bare");
    await score("bare", 4);
    expect(await latestLine("bare")).toEqual(["latest critique: none — review 002 of iteration #2 saved none"]);
  }, 90_000);

  it("status never offers an older critique for a newest one that is missing or unreadable", async () => {
    await twice("gone");
    const md = reviewFile("gone", 2, "001.md");
    const none = "latest critique: none — review 001 of iteration #2: its critique ";
    rmSync(md);
    expect(await latestLine("gone")).toEqual([none + "file is missing"]);
    mkdirSync(md);
    expect(await latestLine("gone")).toEqual([none + "cannot be read"]);
    rmSync(md, { recursive: true });
    symlinkSync("001.md", md);
    expect(await latestLine("gone")).toEqual([none + "cannot be read"]);
  }, 90_000);

  it("status never offers an older critique when the newest record is damaged", async () => {
    await twice("cutoff");
    writeFileSync(reviewFile("cutoff", 2, "001.json"), '{ "id": "0');
    expect(await latestLine("cutoff")).toEqual(["latest critique: none — review 001 of iteration #2 is unreadable"]);
    // The same for an older iteration that was reviewed again, and last.
    await score("cutoff", 4, "--iteration", "1", "--critique", "the first, again");
    await score("cutoff", 4, "--iteration", "1", "--critique", "and once more");
    writeFileSync(reviewFile("cutoff", 2, "001.json"), JSON.stringify({ id: "001", at: "2000", iteration: 2, hash: store.readState("cutoff").iterations[1].hash, scores: { mean: 4 }, critique: "001.md" }));
    writeFileSync(reviewFile("cutoff", 1, "003.json"), '{ "id": "0');
    expect(await latestLine("cutoff")).toEqual(["latest critique: none — review 003 of iteration #1 is unreadable"]);
  }, 150_000);

  it("a critique file that cannot be read is named, and status carries on", async () => {
    project("unread");
    for (const words of ["first", "second", "third", "fourth"]) await score("unread", 4, "--critique", words);
    const md = (id: string) => join(store.iterationDir("unread", 1), "reviews", id + ".md");
    for (const id of ["002", "003", "004"]) rmSync(md(id));
    mkdirSync(md("002"));
    symlinkSync("003.md", md("003"));
    const status = await ct(["status", "unread"]);
    expect(status.code, status.out).toBe(0);
    expect(status.out).toContain("review 002: its critique cannot be read\n");
    expect(status.out).toContain("review 003: its critique cannot be read\n");
    expect(status.out).toContain("review 004: its critique file is missing\n");
    expect(status.out).not.toContain("review 001:");
    expect(status.out).toContain("latest critique: none — review 004 of iteration #1: its critique file is missing\n");
    expect(status.result.iterations[0].reviews.map((r) => r.critiqueProblem)).toEqual([undefined, "unreadable", "unreadable", "missing"]);
    expect((await reviews()).latestCritique("unread", 1)).toBeUndefined();
  }, 90_000);

  it("status says when a critique is missing", async () => {
    project("unsaid");
    const bare = await score("unsaid", 4);
    expect(bare.code, bare.out).toBe(0);
    expect(bare.out).toContain("critique is incomplete: no critique");
    expect(bare.result.critiqueGaps).toEqual(["no critique"]);
    expect((await ct(["status", "unsaid"])).out).toContain("review 001 · mean 4 · no video reviewed · critique missing");

    const thin = await score("unsaid", 4, "--critique", "Looks good at 0:02.");
    expect(thin.out).toContain("critique is incomplete: no strongest moment, nothing to keep");
    expect(thin.result.critiqueGaps).toEqual(["no strongest moment", "nothing to keep"]);
    const status = await ct(["status", "unsaid"]);
    // The review without one is superseded now, and nobody is asked to fix it.
    expect(status.out).toContain("review 001 · mean 4 · superseded\n");
    expect(status.out).not.toContain("critique missing");
    expect(status.result.iterations[0].reviews.map((r) => r.critiqueGaps)).toEqual([["no critique"], ["no strongest moment", "nothing to keep"]]);

    const whole = await score("unsaid", 4, "--critique", "Strongest moment: the carry @00:02.00\nKeep: it");
    expect(whole.out).not.toContain("incomplete");
    expect(whole.result.critiqueGaps).toEqual([]);
  }, 90_000);

  it("the private review says when no critique was saved", async () => {
    const { privateReview } = await import("../src/cli/lib/report.js");
    const words = { slug: "s", iteration: 1, verdicts: [] };
    const missing = "No critique was saved with this review.";
    expect(privateReview({ ...words, scored: true })).toContain(`## Critique\n\n${missing}`);
    expect(privateReview({ ...words, scored: true, critique: "said\n" })).not.toContain(missing);
    expect(privateReview(words)).not.toContain(missing);
    const damaged = privateReview({ ...words, scored: true, unreadable: "002" });
    expect(damaged).toContain("## Critique\n\nThe latest review (002) is unreadable, so its critique is not shown.");
    expect(damaged).not.toContain(missing);
  });
});

describe("the critic's instructions", () => {
  it("the critic is told to save the whole critique", () => {
    const critic = readFileSync(join(pkg, "plugin", "agents", "critic.md"), "utf8");
    expect(critic).toContain("--file -");
    expect(critic).toMatch(/--file - <<'CRITIQUE'\n[\s\S]*?\nCRITIQUE\n/);
  });

  it("a thin critique is completed once, in the labels the check reads", async () => {
    const { makeVideoPrompt, reviewPrompt } = await import("../src/mcp/prompts.js");
    const critic = readFileSync(join(pkg, "plugin", "agents", "critic.md"), "utf8");
    for (const text of [critic, makeVideoPrompt({ brief: "b" }), reviewPrompt({ slug: "s" })]) {
      const told = text.slice(text.indexOf("critiqueGaps")).replace(/\s+/g, " ").slice(0, 260);
      expect(told).toMatch(/score (once more|again once), and only once/);
      for (const label of ["Strongest moment:", "Keep", "00:01.20"]) expect(told).toContain(label);
    }
  });

  it("iterate reviews the current cut when there is no current critique", () => {
    const text = readFileSync(join(pkg, "plugin", "commands", "iterate.md"), "utf8").replace(/\s+/g, " ");
    expect(text).toContain("the `current critique:` path");
    expect(text).toContain("When that line says `none` (a reason may follow), or is not there, have the critic review the current cut first; never work from an older critique.");
  });

  it("the commands speak of the newest review", () => {
    for (const name of ["iterate.md", "make-video.md"]) {
      const text = readFileSync(join(pkg, "plugin", "commands", name), "utf8").replace(/\s+/g, " ");
      expect(text, name).toContain("show the newest review with its critique");
    }
    expect(readFileSync(join(pkg, "plugin", "commands", "iterate.md"), "utf8")).toContain("`latest critique:`");
  });
});
