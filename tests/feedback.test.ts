/**
 * `ct feedback` against a throwaway git repo: the owner's words must come back byte for byte, and
 * report.md, which is committed, must show none of them. The work root is fixed when src/paths.ts is
 * first imported, so CT_ROOT is set before the store is imported: do not add a static import of
 * anything under src/ that reaches paths.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
let root: string;
let store: typeof import("../src/cli/lib/store.js");
let decisions: typeof import("../src/cli/lib/decisions.js");
let sourceHash: typeof import("../src/build/hash.js").sourceHash;
const previousRoot = process.env.CT_ROOT;

const file = (slug: string, ...p: string[]) => join(root, "projects", slug, ...p);
const logFile = (slug: string) => file(slug, ".continuity", "decisions.jsonl");
const logText = (slug: string) => (existsSync(logFile(slug)) ? readFileSync(logFile(slug), "utf8") : "");
const stateText = (slug: string) => readFileSync(file(slug, ".continuity", "state.json"), "utf8");
const saved = (slug: string) => decisions.readDecisions(slug).decisions.filter((d) => d.kind === "feedback");

/** A project from the template, with one checked iteration. */
function project(slug: string) {
  mkdirSync(file(slug, "scenes"), { recursive: true });
  for (const f of ["brief.md", "storyboard.json", "scenes/hook.tsx"]) writeFileSync(file(slug, f), readFileSync(join(pkg, "templates", "project", f)));
  store.currentIteration(slug);
}
const edit = (slug: string) => writeFileSync(file(slug, "scenes", "hook.tsx"), readFileSync(file(slug, "scenes", "hook.tsx"), "utf8") + "\n// edited\n");

interface Result {
  id: string;
  words: string;
  scene?: string;
  time?: number;
  iteration: number | null;
  total: number;
  feedback: { id: string; words: string; by: string; scene?: string; time?: number; cut?: { iteration: number; hash: string; digest?: string } }[];
  verdicts: unknown;
  markdown: string;
}

let runs = 0;
function ct(args: string[], opts: { stdin?: string | Buffer; after?: number; env?: Record<string, string> } = {}): Promise<{ code: number | null; out: string; result: Result }> {
  const resultFile = join(root, `result-${++runs}.json`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(pkg, "bin", "ct.mjs"), ...args], { cwd: root, env: { ...process.env, CT_ROOT: root, CT_RESULT_FILE: resultFile, ...opts.env } });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", reject);
    child.stdin.on("error", () => {});
    if (opts.after) setTimeout(() => child.stdin.end(opts.stdin), opts.after);
    else child.stdin.end(opts.stdin ?? "");
    child.on("close", (code) => resolve({ code, out, result: existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, "utf8")) : undefined }));
  });
}
const feedback = (slug: string, ...more: string[]) => ct(["feedback", slug, ...more]);
const pipe = (slug: string, stdin: string | Buffer, ...more: string[]) => ct(["feedback", slug, "--file", "-", ...more], { stdin });

// A byte order mark, quotes, backticks, `$`, emoji, blank lines, leading and trailing spaces, CRLF
// and the two separators that split lines in some readers.
const WORDS = "\uFEFF  The opening is \"beautiful\". Keep it's `glow`: $HOME $(pwd) \\n stays.\r\n\r\n\n\t👩‍🎨 é\u2028— and\u2029this  ";

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ct-feedback-"));
  writeFileSync(join(root, "continuity.json"), "{}");
  const ignore = readFileSync(join(pkg, "templates", "init", "gitignore"), "utf8")
    .replaceAll("{{projects}}", "projects")
    .replaceAll("{{build}}", "build")
    .replaceAll("{{out}}", "out");
  writeFileSync(join(root, ".gitignore"), ignore);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "projects"));
  writeFileSync(join(root, "projects", "package.json"), '{ "type": "module" }');
  process.env.CT_ROOT = root;
  const paths = await import("../src/paths.js");
  expect(paths.PROJECTS_DIR).toBe(join(root, "projects"));
  store = await import("../src/cli/lib/store.js");
  decisions = await import("../src/cli/lib/decisions.js");
  ({ sourceHash } = await import("../src/build/hash.js"));
}, 60_000);

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

describe("ct feedback", () => {
  it("the words come back exactly", async () => {
    project("exact");
    const source = join(root, "words.txt");
    writeFileSync(source, WORDS + "\n");
    const runs = [await feedback("exact", `--words=${WORDS}`), await feedback("exact", "--file", source), await pipe("exact", WORDS + "\n")];
    for (const r of runs) {
      expect(r.code, r.out).toBe(0);
      expect(Buffer.from(r.result.words).equals(Buffer.from(WORDS))).toBe(true);
    }
    expect(saved("exact").map((d) => d.words)).toEqual([WORDS, WORDS, WORDS]);
    const listed = await feedback("exact");
    expect(listed.code, listed.out).toBe(0);
    expect(listed.result.feedback.map((d) => [d.id, d.words, d.by])).toEqual([["d1", WORDS, "owner"], ["d2", WORDS, "owner"], ["d3", WORDS, "owner"]]);
    // Words that look like a flag are words when joined to theirs with "=".
    expect((await feedback("exact", "--words=--no-reason, really")).result.words).toBe("--no-reason, really");
    const long = "a long note. ".repeat(4000);
    expect((await feedback("exact", `--words=${long}`)).result.words).toBe(long);
  }, 240_000);

  it("words that arrive late are waited for", async () => {
    project("late");
    // Written late, so the command is already reading when they arrive: a synchronous read fails here.
    const r = await ct(["feedback", "late", "--file", "-"], { stdin: "worth the wait\n", after: 4000 });
    expect(r.code, r.out).toBe(0);
    expect(r.result.words).toBe("worth the wait");
  }, 240_000);

  it("the listing and status say what the log could not give", async () => {
    project("torn");
    await feedback("torn", "--words", "kept");
    writeFileSync(logFile("torn"), logText("torn") + "{ cut off\n");
    const r = await feedback("torn");
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("decisions.jsonl: line 2 is unreadable and was left out");
    expect(r.result.feedback).toHaveLength(1);
  }, 240_000);

  it("status shows what was said before the first check", async () => {
    mkdirSync(file("unchecked"), { recursive: true });
    await feedback("unchecked", "--words", "Start with the product.");
    const r = await ct(["status", "unchecked"]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("no iterations yet");
    expect(r.out).toContain("feedback d1: Start with the product.\n");
  }, 240_000);

  it("a heredoc's last newline is the only thing removed", async () => {
    project("newline");
    for (const [sent, kept] of [["a\n\n\n", "a\n\n"], ["a\n", "a"], ["a", "a"], ["a\r\n", "a\r"], ["\n\n a \n", "\n\n a "]]) {
      const r = await pipe("newline", sent);
      expect(r.result?.words, JSON.stringify(sent) + r.out).toBe(kept);
    }
    // From a file that is all: what is typed on the command line is kept whole.
    expect((await feedback("newline", "--words=a\n")).result.words).toBe("a\n");
  }, 240_000);

  it("what cannot be kept as typed is refused and nothing is saved", async () => {
    project("refused");
    const before = stateText("refused");
    const bytes = Buffer.from([0x6b, 0x65, 0x65, 0x70, 0x20, 0xe9, 0x0a]);
    const latin = join(root, "latin1.txt");
    writeFileSync(latin, bytes);
    const cases: [string[], string | Buffer | undefined, string][] = [
      [["--file", "-"], bytes, "not valid UTF-8"],
      [["--file", latin], undefined, "not valid UTF-8"],
      [["--file", "-"], " \n\t\n", "blank"],
      [["--file", "-"], "", "blank"],
      [["--words="], undefined, "blank"],
      [["--words", " \n "], undefined, "blank"],
      [["--words", "--keep it"], undefined, "--words needs a value"],
      [["--words", "a", "--file", "-"], "b", "not both"],
      [["--file", "nope.txt"], undefined, "cannot read --file nope.txt"],
      [["--words", "a", "--at=-1"], undefined, "--at"],
      [["--words", "a", "--at", "soon"], undefined, "--at"],
      [["--scene", "hook"], undefined, "--words or --file"],
      [["--at", "1"], undefined, "--words or --file"],
      [["the words"], undefined, "unexpected argument"],
    ];
    for (const [args, stdin, message] of cases) {
      const r = await ct(["feedback", "refused", ...args], { stdin });
      expect(r.code, `${args.join(" ")}: ${r.out}`).toBe(2);
      expect(r.out, args.join(" ")).toContain(message);
    }
    const terminal = await ct(["feedback", "refused", "--file", "-"], { env: { NODE_OPTIONS: "--import=data:text/javascript,process.stdin.isTTY=true" } });
    expect(terminal.code, terminal.out).toBe(2);
    expect(terminal.out).toContain("stdin is a terminal");
    expect(logText("refused")).toBe("");
    expect(stateText("refused")).toBe(before);
    expect((await feedback("nosuch", "--words", "hello")).code).toBe(2);
    expect((await feedback("nosuch")).code).toBe(2);
    expect(existsSync(file("nosuch"))).toBe(false);
  }, 240_000);

  it("feedback is tied to the cut on screen", async () => {
    project("cut");
    edit("cut");
    store.currentIteration("cut");
    store.updateIteration("cut", 2, { render: { file: "out/cut.mp4", draft: true, at: "", digest: "d1g3st" } });
    const before = stateText("cut");
    const r = await feedback("cut", "--words", "Keep the opening.", "--scene", "hook", "--at", "1.5");
    expect(r.code, r.out).toBe(0);
    expect(r.result).toEqual({ id: "d1", words: "Keep the opening.", scene: "hook", time: 1.5, iteration: 2, total: 1 });
    expect(saved("cut")[0]).toMatchObject({ kind: "feedback", by: "owner", scene: "hook", time: 1.5, cut: { iteration: 2, hash: sourceHash("cut").combined, digest: "d1g3st" } });
    expect(Number.isNaN(Date.parse(saved("cut")[0].at))).toBe(false);
    expect((await feedback("cut", "--words", "At the start.", "--at", "0")).result).toMatchObject({ time: 0, total: 2 });
    expect(stateText("cut")).toBe(before);
    expect(execFileSync("git", ["check-ignore", "projects/cut/.continuity/decisions.jsonl"], { cwd: root, encoding: "utf8" }).trim()).toBe("projects/cut/.continuity/decisions.jsonl");
  }, 240_000);

  it("…and to none when the sources changed", async () => {
    project("moved");
    edit("moved");
    const before = stateText("moved");
    const r = await feedback("moved", "--words", "Slower.");
    expect(r.code, r.out).toBe(0);
    expect(r.result).toEqual({ id: "d1", words: "Slower.", iteration: null, total: 1 });
    expect(saved("moved")[0]).not.toHaveProperty("cut");
    expect(store.readState("moved").iterations).toHaveLength(1);
    expect(stateText("moved")).toBe(before);

    mkdirSync(file("fresh"), { recursive: true });
    expect((await feedback("fresh", "--words", "Before any check.")).result.iteration).toBeNull();
    expect(store.readState("fresh").iterations).toHaveLength(0);
  }, 240_000);

  it("an unknown scene is refused, with a suggestion", async () => {
    project("scene");
    const r = await feedback("scene", "--words", "x", "--scene", "hok");
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain('no scene "hok" in storyboard.json (did you mean "hook"?)');
    expect((await feedback("scene", "--words", "x", "--scene", "zzzzzz")).out).not.toContain("did you mean");
    writeFileSync(file("scene", "storyboard.json"), "{ not json");
    const broken = await feedback("scene", "--words", "x", "--scene", "hook");
    expect(broken.code, broken.out).not.toBe(0);
    expect(broken.out).toContain("cannot read storyboard.json");
    expect(logText("scene")).toBe("");
    // Without a scene there is nothing to look up, so the words are still kept.
    expect((await feedback("scene", "--words", "x")).code).toBe(0);
  }, 240_000);

  it("picks and feedback share one log and one id sequence", async () => {
    project("both");
    edit("both");
    store.currentIteration("both");
    const verdict = (reason: string) => ct(["verdict", "both", "1", "2", "--winner", "tie", "--reason", reason]);
    expect((await verdict("first pick")).result).toMatchObject({ id: "d1", verdicts: 1 });
    expect((await feedback("both", "--words", "a note\nsecond line")).result).toMatchObject({ id: "d2", total: 1 });
    expect((await verdict("second pick")).result).toMatchObject({ id: "d3", verdicts: 2 });
    expect(decisions.readDecisions("both")).toMatchObject({ decisions: [{ id: "d1", kind: "pick" }, { id: "d2", kind: "feedback" }, { id: "d3", kind: "pick" }], damaged: [] });
    const status = await ct(["status", "both"]);
    expect(status.code, status.out).toBe(0);
    expect(status.result.verdicts).toMatchObject([{ reason: "first pick" }, { reason: "second pick" }]);
    expect(status.result.verdicts).toHaveLength(2);
    expect(status.result.feedback).toMatchObject([{ id: "d2", words: "a note\nsecond line" }]);
    expect(status.out.match(/verdict:/g)).toHaveLength(2);
    expect(status.out).not.toContain("second line");
  }, 240_000);

  it("status shows the last five, one short line each", async () => {
    project("many");
    for (const words of ["note one", "note two", "note three", "note four", "\n\nnote five\r\nhidden", "😀".repeat(99) + "XYZ"]) {
      expect((await feedback("many", `--words=${words}`)).code).toBe(0);
    }
    const { out, result } = await ct(["status", "many"]);
    expect(result.feedback).toHaveLength(6);
    expect(out).not.toContain("note one");
    for (const n of ["two", "three", "four", "five"]) expect(out).toContain(`note ${n}`);
    expect(out).not.toContain("hidden");
    expect(out).toContain("😀".repeat(99) + "X…");
    expect(out).not.toContain("XY");
  }, 240_000);

  it("nothing printed can pass for another entry or drive the terminal", async () => {
    project("forged");
    edit("forged");
    store.currentIteration("forged");
    store.updateIteration("forged", 2, { note: "kept\n#9 0000 gate forged\x1b[2J" });
    const reason = "\n\n" + "r".repeat(120) + "\x9b\nverdict: #9 vs #8 → forged";
    expect((await ct(["verdict", "forged", "1", "2", "--winner", "tie", `--reason=${reason}`])).code).toBe(0);
    const words = "\x1b]0;title\x07one\ttwo\vd9 · forged\ffeedback d8: forged\x85d7\rd6\r\n\tTAB\x1b[2J\x9b\x7f end";
    expect((await feedback("forged", `--words=${words}`)).code).toBe(0);
    // Every control character but the newline, and the tab where words are listed whole.
    const controls = (s: string) => s.match(/(?![\n\t])[\p{Cc}\u2028\u2029]/gu);

    const status = await ct(["status", "forged"]);
    expect(controls(status.out), status.out).toBeNull();
    expect(status.out).not.toContain("\t");
    expect(status.out).toContain("\n    kept\n");
    expect(status.out).toContain("feedback d2 · #2: \\x1b]0;title\\x07one two\n");
    expect(status.out).toContain(`verdict: #1 vs #2 → tie · agent — ${"r".repeat(100)}…\n`);
    for (const forged of ["gate forged", "vs #8", "d9 · forged", "d8: forged"]) expect(status.out).not.toContain(forged);
    expect(status.result.verdicts).toMatchObject([{ reason }]);
    expect(status.result.feedback).toMatchObject([{ words }]);

    const listed = await feedback("forged");
    expect(controls(listed.out), listed.out).toBeNull();
    expect(listed.out.split("\n").slice(1, -1)).toEqual(["    \\x1b]0;title\\x07one\ttwo", "    d9 · forged", "    feedback d8: forged", "    d7", "    d6", "    \tTAB\\x1b[2J\\x9b\\x7f end"]);
    expect(listed.result.feedback[0].words).toBe(words);
    expect(saved("forged")[0].words).toBe(words);

    // A log edited by hand: what heads an entry is one printed line too.
    writeFileSync(logFile("forged"), JSON.stringify({ id: "d1\nd2 · forged", at: "\x1b[2J", kind: "feedback", by: "owner", words: "w", scene: "a\rb" }) + "\n");
    const edited = await feedback("forged");
    expect(controls(edited.out), edited.out).toBeNull();
    expect(edited.out.split("\n").slice(0, -1)).toEqual(["d1\\x0ad2 · forged · \\x1b[2J · a\\x0db", "    w"]);
  }, 240_000);

  it("notes saved at once all get their own id", async () => {
    project("parallel");
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => feedback("parallel", "--words", `note ${i}`)));
    for (const r of all) expect(r.code, r.out).toBe(0);
    expect(saved("parallel").map((d) => d.id)).toEqual(Array.from({ length: 12 }, (_, i) => `d${i + 1}`));
    expect(new Set(saved("parallel").map((d) => d.words)).size).toBe(12);
  }, 240_000);

  it("feedback alone protects the log and private report without announcing it in public", async () => {
    const slug = "only-feedback";
    project(slug);
    const ignore = join(root, ".gitignore");
    const rules = readFileSync(ignore, "utf8");
    const dir = `projects/${slug}/.continuity`;
    const privatePath = `${dir}/review.md`;
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    const { feedback: command } = await import("../src/cli/commands/feedback.js");
    const save = () => command.run({ _: [slug], flags: { words: "ONLY-PRIVATE" } });
    try {
      writeFileSync(ignore, rules + `\n!${dir}/decisions.jsonl\n`);
      await expect(save()).rejects.toThrow("decisions.jsonl stays private");
      expect(logText(slug)).toBe("");
      writeFileSync(ignore, rules + `\n!${privatePath}\n`);
      expect(await save()).toBe(0);
      for (const name of ["report.md", "review.md"]) writeFileSync(join(root, dir, name), "previous");
      const refuse = async () => {
        const r = await ct(["report", slug]);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("review.md stays private");
        for (const name of ["report.md", "review.md"]) expect(readFileSync(join(root, dir, name), "utf8")).toBe("previous");
      };
      await refuse();
      git("add", privatePath);
      writeFileSync(ignore, rules);
      try {
        await refuse();
      } finally {
        git("rm", "--cached", "-q", privatePath);
      }
      const r = await ct(["report", slug]);
      expect(r.code, r.out).toBe(0);
      expect(readFileSync(join(root, privatePath), "utf8")).toContain("ONLY-PRIVATE");
      expect(readFileSync(join(root, dir, "report.md"), "utf8")).not.toMatch(/ONLY-PRIVATE|feedback|review\.md/i);
    } finally {
      writeFileSync(ignore, rules);
    }
  }, 240_000);

  it("feedback never reaches the shared report", async () => {
    project("told");
    const report = async () => {
      const r = await ct(["report", "told"]);
      expect(r.code, r.out).toBe(0);
      return { r, shared: readFileSync(file("told", ".continuity", "report.md"), "utf8"), kept: readFileSync(file("told", ".continuity", "review.md"), "utf8") };
    };
    const before = await report();
    expect(before.kept).toContain("No private notes on this iteration.");
    expect((await feedback("told", "--words", "ZZ-FIRST\n## ZZ-HEADING", "--scene", "hook", "--at", "1.25")).code).toBe(0);
    edit("told");
    store.currentIteration("told");
    expect((await feedback("told", "--words", "  ZZ-SECOND  ")).code).toBe(0);
    const after = await report();
    // Only the iteration moved on: not a word, a count or the line about private notes is new.
    const same = (md: string) => md.replace(/^## Iteration #\d+.*$/m, "").replace(/^- Sources: .*$/m, "");
    expect(same(after.shared)).toBe(same(before.shared));
    expect(after.shared).not.toContain("review.md");
    // The paths are left out: the temp folder's own name has "feedback" in it.
    expect(JSON.stringify({ ...after.r.result, file: "", privateFile: "" })).not.toMatch(/ZZ-|feedback/i);
    expect(after.r.out).not.toMatch(/ZZ-|feedback/i);
    expect(after.kept).toContain("## Feedback\n");
    expect(after.kept).toContain("\n    ZZ-FIRST\n    ## ZZ-HEADING\n");
    expect(after.kept).toContain("\n      ZZ-SECOND  \n");
    expect(after.kept).toMatch(/d1 · .* · iteration #1 · hook · 00:01\.25/);
    expect(after.kept).not.toContain("No private notes");
  }, 240_000);
});

describe("the instructions", () => {
  const read = (...p: string[]) => readFileSync(join(pkg, "plugin", ...p), "utf8");
  // The closing word ends a heredoc only at column 0, and quoting it keeps `$` and backticks as typed.
  const heredoc = /^npx ct feedback <slug> --file - <<'OWNER_WORDS'\n[\s\S]*?\nOWNER_WORDS$/m;

  it("iterate saves the notes before applying them", () => {
    const text = read("commands", "iterate.md");
    const at = (s: string) => {
      expect(text).toContain(s);
      return text.indexOf(s);
    };
    expect(text).toMatch(heredoc);
    expect(at("\n1. ")).toBeLessThan(at("ct feedback <slug>"));
    expect(at("ct feedback <slug>")).toBeLessThan(at("\n2. "));
    expect(at("ct feedback <slug>")).toBeLessThan(at("Apply the notes"));
    expect(text).toMatch(/never paraphrase/i);
    expect(text).toContain("pick another");
  });

  it("only the agent talking with the user saves feedback, wherever a subagent could read otherwise", async () => {
    const rule = "Only the agent talking with the user saves feedback; a subagent never does, even for notes passed on from the user.";
    const { INSTRUCTIONS, makeVideoPrompt, reviewPrompt } = await import("../src/mcp/prompts.js");
    const texts: Record<string, string> = {
      skill: read("skills", "continuity", "SKILL.md"),
      "scene-builder": read("agents", "scene-builder.md"),
      director: read("agents", "director.md"),
      critic: read("agents", "critic.md"),
      iterate: read("commands", "iterate.md"),
      instructions: INSTRUCTIONS,
      "make-video": makeVideoPrompt({ brief: "b" }),
      review: reviewPrompt({ slug: "s" }),
      tool: readFileSync(join(pkg, "src", "mcp", "tools.ts"), "utf8"),
    };
    for (const [name, text] of Object.entries(texts)) expect(text.replace(/\s+/g, " "), name).toContain(rule);
  });

  it("the studio skill keeps what was said about the film, and nothing else", () => {
    const text = read("skills", "continuity", "SKILL.md");
    expect(text).toMatch(heredoc);
    expect(text).toContain("nothing else from the chat");
  });
});
