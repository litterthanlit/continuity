/**
 * `ct verdict` and the decision log against a throwaway git repo. The work root is fixed when
 * src/paths.ts is first imported, so CT_ROOT is set before the store is imported: do not add a
 * static import of anything under src/ that reaches paths.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
let root: string;
let store: typeof import("../src/cli/lib/store.js");
let decisions: typeof import("../src/cli/lib/decisions.js");
const previousRoot = process.env.CT_ROOT;

const file = (slug: string, ...p: string[]) => join(root, "projects", slug, ...p);
const logFile = (slug: string) => file(slug, ".continuity", "decisions.jsonl");
const logText = (slug: string) => (existsSync(logFile(slug)) ? readFileSync(logFile(slug), "utf8") : "");
const stateText = (slug: string) => readFileSync(file(slug, ".continuity", "state.json"), "utf8");
const marks = (n: number) => ({ intent: n, composition: n, typography: n, temporal: n, craft: n, mean: n });

/** A project with two checked iterations: #1 is best, and #2 earns the place if it wins. */
function project(slug: string) {
  mkdirSync(file(slug), { recursive: true });
  writeFileSync(file(slug, "storyboard.json"), "{}");
  mkdirSync(file(slug, ".continuity"), { recursive: true });
  const gate = { ok: true, errors: 0, warnings: 0, at: "" };
  const it = (n: number) => ({ n, hash: `hash${n}`, createdAt: "", gate, scores: marks(4) });
  writeFileSync(file(slug, ".continuity", "state.json"), JSON.stringify({ iterations: [it(1), it(2)], best: 1, verdicts: [] }));
}

/** The fields of a command's result these tests read. */
interface Result {
  id: string;
  outcome: string;
  winner: number | null;
  by: string;
  best: number | null;
  damagedDecisions: number[];
  verdicts: number & { a: number; b: number; winner: number | null; outcome: string; by: string; reason: string | null; at: string }[];
  markdown: string;
}

let runs = 0;
function ct(args: string[], cwd = root, io: { stdin?: string | Buffer; after?: number; env?: Record<string, string> } = {}): Promise<{ code: number | null; out: string; result: Result }> {
  const resultFile = join(cwd, `result-${++runs}.json`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(pkg, "bin", "ct.mjs"), ...args], { cwd, env: { ...process.env, CT_ROOT: cwd, CT_RESULT_FILE: resultFile, ...io.env } });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", reject);
    child.stdin.on("error", () => {});
    if (io.after) setTimeout(() => child.stdin.end(io.stdin), io.after);
    else child.stdin.end(io.stdin ?? "");
    child.on("close", (code) => resolve({ code, out, result: existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, "utf8")) : undefined }));
  });
}
const verdict = (slug: string, winner: string, ...more: string[]) => ct(["verdict", slug, "1", "2", "--winner", winner, ...more]);
const read = (slug: string) => decisions.readDecisions(slug);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ct-decisions-"));
  writeFileSync(join(root, "continuity.json"), "{}");
  const ignore = readFileSync(join(pkg, "templates", "init", "gitignore"), "utf8")
    .replaceAll("{{projects}}", "projects")
    .replaceAll("{{build}}", "build")
    .replaceAll("{{out}}", "out");
  writeFileSync(join(root, ".gitignore"), ignore);
  execFileSync("git", ["init", "-q"], { cwd: root });
  process.env.CT_ROOT = root;
  const paths = await import("../src/paths.js");
  expect(paths.PROJECTS_DIR).toBe(join(root, "projects"));
  store = await import("../src/cli/lib/store.js");
  decisions = await import("../src/cli/lib/decisions.js");
}, 60_000);

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

describe("ct verdict", () => {
  it("a tie, a rejection and a deferral leave the best alone", async () => {
    project("tie");
    for (const [i, outcome] of ["tie", "neither", "later"].entries()) {
      const r = await verdict("tie", outcome, "--reason", "not yet");
      expect(r.code, r.out).toBe(0);
      expect(r.result).toEqual({ id: `d${i + 1}`, outcome, winner: null, by: "agent", best: 1, verdicts: i + 1 });
    }
    expect(store.readState("tie").best).toBe(1);
    expect(read("tie").decisions.map((d) => d.kind === "pick" && d.outcome)).toEqual(["tie", "neither", "later"]);
  });

  it("a winner that earns it becomes best", async () => {
    project("win");
    const r = await verdict("win", "2", "--reason", "clearer");
    expect(r.code, r.out).toBe(0);
    expect(r.result).toEqual({ id: "d1", outcome: "b", winner: 2, by: "agent", best: 2, verdicts: 1 });
    expect(store.readState("win").best).toBe(2);
    const [d] = read("win").decisions;
    expect(d).toMatchObject({ kind: "pick", options: [{ iteration: 1, hash: "hash1" }, { iteration: 2, hash: "hash2" }], words: "clearer" });
    expect(Number.isNaN(Date.parse(d.at))).toBe(false);
    // Below the creative bar, the pick is kept and the best is not moved.
    store.updateIteration("win", 1, { scores: marks(3) });
    expect((await verdict("win", "1", "--reason", "older")).result).toMatchObject({ outcome: "a", winner: 1, best: 2 });
  });

  it("a winner without a passing gate is not promoted", async () => {
    for (const [slug, gate] of [["failed", { ok: false, errors: 1, warnings: 0, at: "" }], ["unchecked", undefined]] as const) {
      project(slug);
      store.updateIteration(slug, 2, { gate });
      const r = await verdict(slug, "2", "--no-reason");
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("#2 has no passing gate");
      expect(r.result).toMatchObject({ winner: 2, best: 1 });
      expect(store.readState(slug).best).toBe(1);
      // With no best at all it is still not one.
      const s = store.readState(slug);
      delete s.best;
      store.writeState(slug, s);
      expect((await verdict(slug, "2", "--no-reason")).result.best).toBeNull();
    }
  });

  it("a winner with more gate errors than the best is not promoted", async () => {
    project("errors");
    store.updateIteration("errors", 2, { gate: { ok: true, errors: 2, warnings: 0, at: "" } });
    store.updateIteration("errors", 1, { gate: { ok: true, errors: 1, warnings: 0, at: "" } });
    const r = await verdict("errors", "2", "--no-reason");
    expect(r.result, r.out).toMatchObject({ winner: 2, best: 1 });
    expect(r.out).toContain("best stays #1");
    expect(store.readState("errors").best).toBe(1);
  });

  it("a pick keeps the render each side was judged on", async () => {
    project("digests");
    store.updateIteration("digests", 1, { render: { file: "a.mp4", draft: true, at: "", digest: "one" } });
    store.updateIteration("digests", 2, { render: { file: "b.mp4", draft: false, at: "", digest: "two" } });
    expect((await verdict("digests", "tie", "--no-reason")).code).toBe(0);
    expect(read("digests").decisions).toMatchObject([{ options: [{ iteration: 1, hash: "hash1", digest: "one" }, { iteration: 2, hash: "hash2", digest: "two" }] }]);
  });

  it("who was recorded is printed for a winner as for a tie, before what became of the best", async () => {
    project("printed");
    const won = await verdict("printed", "2", "--no-reason");
    expect(won.out).toContain("recorded: #1 vs #2 → #2 (agent)\n");
    expect(won.out.indexOf("recorded:")).toBeLessThan(won.out.indexOf("#2 is now the best"));
    expect((await verdict("printed", "1", "--by", "owner", "--no-reason")).out).toContain("recorded: #1 vs #2 → #1 (owner)\n");
    expect((await verdict("printed", "tie", "--no-reason")).out).toContain("recorded: #1 vs #2 → tie (agent)\n");
  });

  it("the documented form keeps the owner's words through the shell", async () => {
    // What "--reason \"…\"" would have changed, an apostrophe, and a first line that looks like a flag.
    const words = "--keep #2: I'd pay $50 for it, not $HOME or $(date).\n\n  The `calm` one says \"go\" or 'stay' \\o/ \\n";
    for (const [i, path] of ["commands/iterate.md", "commands/make-video.md", "agents/critic.md", "skills/critique/SKILL.md"].entries()) {
      const slug = `shell${i}`;
      project(slug);
      const doc = readFileSync(join(pkg, "plugin", path), "utf8");
      const form = /^npx ct verdict <slug> .* --by owner --reason-file - <<'OWNER_WORDS'\n<their words>\nOWNER_WORDS$/m.exec(doc)?.[0];
      expect(form, path).toBeDefined();
      const command = form!
        .replace("npx ct", () => `"${process.execPath}" "${join(pkg, "bin", "ct.mjs")}"`)
        .replace("<slug>", slug)
        .replace(/<(a|best)>/, "1")
        .replace(/<(b|new)>/, "2")
        .replace(/<n\|[^>]*>/, "2")
        .replace("<their words>", () => words);
      execFileSync("bash", ["-c", command], { cwd: root, env: { ...process.env, CT_ROOT: root }, stdio: "pipe" });
      expect(read(slug).decisions.map((d) => d.kind === "pick" && [d.by, d.words]), path).toEqual([["owner", words]]);
    }
  }, 120_000);

  it("no doc puts a heredoc inside $( ), which bash 3.2 mis-reads at an apostrophe", () => {
    const docs = readdirSync(join(pkg, "plugin"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".md"));
    expect(docs.length).toBeGreaterThan(10);
    for (const f of docs) expect(readFileSync(join(pkg, "plugin", f), "utf8"), f).not.toContain("$(cat <<");
  });

  it("--reason-file keeps the text exactly, less one final newline", async () => {
    project("filed");
    const words = "\uFEFFfirst\r\n\n  I'd keep `it`  ";
    const source = join(root, "reason.txt");
    writeFileSync(source, words + "\n");
    const runs = [
      await verdict("filed", "tie", "--reason-file", source),
      await ct(["verdict", "filed", "1", "2", "--winner", "tie", "--reason-file", "-"], root, { stdin: words + "\n" }),
      await ct(["verdict", "filed", "1", "2", "--winner", "tie", "--reason-file", "-"], root, { stdin: "a\n\n\n" }),
      await ct(["verdict", "filed", "1", "2", "--winner", "tie", "--reason-file=-"], root, { stdin: "no newline" }),
    ];
    for (const r of runs) expect(r.code, r.out).toBe(0);
    expect(read("filed").decisions.map((d) => d.words)).toEqual([words, words, "a\n\n", "no newline"]);
  }, 90_000);

  it("a reason that arrives late is waited for", async () => {
    project("late");
    // Written late, so the command is already reading when it arrives: a synchronous read fails here.
    const r = await ct(["verdict", "late", "1", "2", "--winner", "tie", "--reason-file", "-"], root, { stdin: "worth the wait\n", after: 4000 });
    expect(r.code, r.out).toBe(0);
    expect(read("late").decisions.map((d) => d.words)).toEqual(["worth the wait"]);
  }, 90_000);

  it("a reason that cannot be read as typed refuses the verdict", async () => {
    project("unfiled");
    const before = stateText("unfiled");
    const latin = join(root, "latin1.txt");
    writeFileSync(latin, Buffer.from([0x6b, 0xe9, 0x0a]));
    const good = join(root, "good.txt");
    writeFileSync(good, "good\n");
    const only = "give only one of --reason, --reason-file and --no-reason";
    const cases: [string[], { stdin?: string | Buffer; env?: Record<string, string> }, string][] = [
      [["--reason-file", "-"], { stdin: Buffer.from([0x6b, 0xe9, 0x0a]) }, "not valid UTF-8"],
      [["--reason-file", latin], {}, "not valid UTF-8"],
      [["--reason-file", "-"], { stdin: " \n\t\n" }, "--reason-file - is blank"],
      [["--reason-file", "-"], { stdin: "" }, "--reason-file - is blank"],
      [["--reason-file", "nope.txt"], {}, "cannot read --reason-file nope.txt"],
      [["--reason-file", "-"], { env: { NODE_OPTIONS: "--import=data:text/javascript,process.stdin.isTTY=true" } }, "stdin is a terminal"],
      [["--reason-file"], {}, "--reason-file needs a value"],
      [["--reason", "x", "--reason-file", good], {}, only],
      [["--reason-file", good, "--no-reason"], {}, only],
      [["--reason", "x", "--no-reason"], {}, only],
      [["--reason", "x", "--reason-file", good, "--no-reason"], {}, only],
      [["--reason=", "--reason-file", good], {}, only],
    ];
    for (const [args, io, message] of cases) {
      const r = await ct(["verdict", "unfiled", "1", "2", "--winner", "2", ...args], root, io);
      expect(r.code, `${args.join(" ")}: ${r.out}`).toBe(2);
      expect(r.out, args.join(" ")).toContain(message);
    }
    expect(logText("unfiled")).toBe("");
    expect(stateText("unfiled")).toBe(before);
  }, 120_000);

  it("iterate says what follows neither and later", () => {
    const text = readFileSync(join(pkg, "plugin", "commands", "iterate.md"), "utf8").replace(/\s+/g, " ");
    expect(text).toContain("After `neither`, restore the best (`npx ct restore <slug> best`) and ask the user for direction.");
    expect(text).toContain("After `later`, restore the best too (`npx ct restore <slug> best`), so the best cut is what stays in the project, and tell the user the choice is still open.");
  });

  it("a reason is required or marked as not given", async () => {
    project("why");
    for (const more of [[], ["--reason", "  \n "], ["--reason="]]) {
      const r = await verdict("why", "2", ...more);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("say why with --reason, or --no-reason if none was given");
    }
    expect((await verdict("why", "2", "--reason", "x", "--no-reason")).code).toBe(2);
    expect(logText("why")).toBe("");
    expect((await verdict("why", "2", "--no-reason")).code).toBe(0);
    const words = 'first line\n## second "line"\r\nthird\u2028fourth\u2029';
    expect((await verdict("why", "tie", "--reason", words)).code).toBe(0);
    // One line each, whatever splits on: U+2028 and U+2029 are escaped too.
    expect(logText("why").split(/\r\n|[\n\r\u2028\u2029]/)).toHaveLength(3);
    expect(read("why").decisions.map((d) => d.words)).toEqual([null, words]);
  });

  it("an agent's pick is never recorded as the owner's", async () => {
    project("who");
    expect((await verdict("who", "2", "--no-reason")).result.by).toBe("agent");
    for (const by of ["someone", "unknown", "Owner", ""]) {
      const r = await verdict("who", "2", "--no-reason", `--by=${by}`);
      expect(r.code, r.out).toBe(2);
    }
    expect((await verdict("who", "tie", "--by", "owner", "--reason", "I cannot choose")).result.by).toBe("owner");
    expect(read("who").decisions.map((d) => d.by)).toEqual(["agent", "owner"]);
    const s = await ct(["status", "who"]);
    expect(s.result.verdicts).toMatchObject([
      { a: 1, b: 2, winner: 2, outcome: "b", by: "agent", reason: null },
      { a: 1, b: 2, winner: null, outcome: "tie", by: "owner", reason: "I cannot choose" },
    ]);
    expect(s.out).toContain("verdict: #1 vs #2 → #2 · agent\n");
    expect(s.out).toContain("verdict: #1 vs #2 → tie · owner — I cannot choose\n");
  });

  it("decisions made before the log are still read", async () => {
    project("old");
    const s = store.readState("old");
    s.verdicts = [
      { a: 1, b: 2, winner: 2, reason: "", at: "2026-01-01T00:00:00Z" },
      { a: 1, b: 7, winner: 1, reason: "kept the old one", at: "2026-01-02T00:00:00Z" },
    ];
    store.writeState("old", s);
    expect(read("old").decisions).toEqual([
      { id: "v1", at: "2026-01-01T00:00:00Z", kind: "pick", by: "unknown", outcome: "b", words: null, options: [{ iteration: 1, hash: "hash1" }, { iteration: 2, hash: "hash2" }] },
      { id: "v2", at: "2026-01-02T00:00:00Z", kind: "pick", by: "unknown", outcome: "a", words: "kept the old one", options: [{ iteration: 1, hash: "hash1" }, { iteration: 7, hash: "" }] },
    ]);
    const r = await verdict("old", "tie", "--no-reason");
    expect(r.result).toMatchObject({ id: "d1", verdicts: 3 });
    expect(read("old").decisions.map((d) => d.id)).toEqual(["v1", "v2", "d1"]);
    expect(store.readState("old").verdicts).toEqual(s.verdicts);
    expect((await ct(["status", "old"])).out).toContain("verdict: #1 vs #7 → #1 · unknown — kept the old one\n");
  });

  it("an append waits for the state lock", async () => {
    project("held");
    const lock = file("held", ".continuity", "state.lock");
    writeFileSync(lock, "", { flag: "wx" });
    let done = false;
    const run = verdict("held", "2", "--no-reason").then((r) => ((done = true), r));
    // Longer than a whole verdict takes, and well short of the 30 s after which a lock is stale.
    await new Promise((r) => setTimeout(r, 8_000));
    expect(done).toBe(false);
    expect(logText("held")).toBe("");
    rmSync(lock);
    expect((await run).code).toBe(0);
    expect(read("held").decisions).toHaveLength(1);
  });

  it("twenty at once are all kept", async () => {
    project("many");
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => verdict("many", ["1", "2", "tie", "later"][i % 4], "--reason", `run ${i}`)));
    for (const r of all) expect(r.code, r.out).toBe(0);
    const { decisions: kept, damaged } = read("many");
    expect(damaged).toEqual([]);
    const ids = Array.from({ length: 20 }, (_, i) => `d${i + 1}`);
    expect(kept.map((d) => d.id)).toEqual(ids);
    expect(all.map((r) => r.result.id).sort()).toEqual([...ids].sort());
    expect(new Set(kept.map((d) => d.words)).size).toBe(20);
  });

  it("a damaged line is reported, not fatal", async () => {
    project("torn");
    await verdict("torn", "2", "--reason", "first");
    const whole = logText("torn");
    const other = (patch: object) => JSON.stringify({ ...JSON.parse(whole), ...patch }) + "\n";
    // Not a kind, not someone who can decide, not a decision at all; then a write cut short.
    const bad = other({ id: "d2", kind: "mood" }) + other({ id: "d3", by: "nobody" }) + "null\n" + other({ id: "d5", options: [] }) + '{"id":"d6","kind":"pi';
    appendFileSync(logFile("torn"), bad);
    expect(read("torn").damaged).toEqual([2, 3, 4, 5, 6]);
    const r = await verdict("torn", "tie", "--reason", "after the crash");
    expect(r.code, r.out).toBe(0);
    expect(r.result).toMatchObject({ id: "d7", verdicts: 2 });
    expect(logText("torn").startsWith(whole + bad + "\n")).toBe(true);
    expect(read("torn").decisions.map((d) => [d.id, d.words])).toEqual([["d1", "first"], ["d7", "after the crash"]]);
    const s = await ct(["status", "torn"]);
    expect(s.code, s.out).toBe(0);
    for (const line of [2, 3, 4, 5, 6]) expect(s.out).toContain(`decisions.jsonl: line ${line} is unreadable and was left out`);
    expect(s.result.damagedDecisions).toEqual([2, 3, 4, 5, 6]);
  });

  it("a refused verdict writes nothing", async () => {
    project("no");
    const before = stateText("no");
    for (const args of [
      ["1", "2", "--winner", "3"],
      ["1", "2", "--winner", "draw"],
      ["1", "2", "--winner="],
      ["1", "2"],
      ["2", "2", "--winner", "2"],
      ["1", "9", "--winner", "9"],
      ["1", "9", "--winner", "tie"],
    ]) {
      const r = await ct(["verdict", "no", ...args, "--reason", "because"]);
      expect(r.code, `${args.join(" ")}: ${r.out}`).toBe(2);
    }
    expect(stateText("no")).toBe(before);
    expect(existsSync(logFile("no"))).toBe(false);
    expect((await ct(["verdict", "nosuch", "1", "2", "--winner", "2", "--no-reason"])).code).toBe(2);
    expect(existsSync(file("nosuch"))).toBe(false);
  });

  it("the log is ignored by Git", async () => {
    project("git");
    await verdict("git", "2", "--no-reason");
    expect(existsSync(logFile("git"))).toBe(true);
    const out = execFileSync("git", ["check-ignore", "projects/git/.continuity/decisions.jsonl"], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
    expect(out.trim()).toBe("projects/git/.continuity/decisions.jsonl");
  });
});

describe("ct report with decisions", () => {
  const slug = "told";
  let result: Result;
  let shared: string;
  let kept: string;

  beforeAll(async () => {
    mkdirSync(file(slug, "scenes"), { recursive: true });
    writeFileSync(join(root, "projects", "package.json"), '{ "type": "module" }');
    for (const f of ["brief.md", "storyboard.json", "scenes/hook.tsx"]) writeFileSync(file(slug, f), readFileSync(join(pkg, "templates", "project", f)));
    store.currentIteration(slug);
    writeFileSync(file(slug, "scenes", "hook.tsx"), readFileSync(file(slug, "scenes", "hook.tsx"), "utf8") + "\n// second\n");
    store.currentIteration(slug);
    for (const args of [["2", "--reason", "ZZ-AGENT\n## ZZ-HEADING"], ["tie", "--by", "owner", "--reason", "ZZ-OWNER"], ["later", "--no-reason"]]) {
      expect((await verdict(slug, args[0], ...args.slice(1))).code).toBe(0);
    }
    const r = await ct(["report", slug]);
    expect(r.code, r.out).toBe(0);
    result = r.result;
    shared = readFileSync(file(slug, ".continuity", "report.md"), "utf8");
    kept = readFileSync(file(slug, ".continuity", "review.md"), "utf8");
  }, 60_000);

  it("the shared history says who chose, and no reason reaches it", () => {
    expect(shared).toContain("## History\n\n- #1 vs #2 → **#2** (agent)\n- #1 vs #2 → tie (owner)\n- #1 vs #2 → later (agent)\n");
    expect(shared).toContain("Review notes are kept locally");
    for (const text of [shared, JSON.stringify(result)]) expect(text).not.toContain("ZZ-");
  });

  it("the reasons stay in review.md, and a pick without one adds nothing there", () => {
    expect(kept).toContain("## Verdicts\n\n- #1 vs #2 → #2 (agent) — ZZ-AGENT\n      ## ZZ-HEADING\n- #1 vs #2 → tie (owner) — ZZ-OWNER\n");
    expect(kept).not.toContain("later");
  });
});
