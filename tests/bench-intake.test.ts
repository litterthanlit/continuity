import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { intake } from "../bench/intake.js";
import { compare, judge, tallyComparison, type Dirs } from "../bench/judge.js";
import { PKG_ROOT } from "../src/paths.js";

let dirs: Dirs, cmp: string, file: string;
const first = { pair: "p1", choice: "B", recall: " First\r\nline\u202e", note: " B 4.25s\u2028\n\x1b[2J hold  " };
const last = { pair: "p3", choice: null, recall: "never submit this", note: "" };
const report = () => ({ comparison: cmp, pass: 2, answers: [first, last] });
const save = (data: unknown) => writeFileSync(file, JSON.stringify(data));
const picks = () => join(dirs.out, "judge-keys", cmp, "picks");
const notes = () => join(dirs.out, "judge-notes", cmp + ".jsonl");
const video = () => join(dirs.out, "judge", cmp, "p1", "pass-2", "B.mp4");
const env = () => ({ ...process.env, BENCH_RESULTS: dirs.results, BENCH_OUT: dirs.out, CT_MCP: "", CT_RESULT_FILE: "" });

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), "ct-intake-"));
  dirs = { root, out: join(root, "out"), results: join(root, "results") };
  mkdirSync(dirs.results);
  mkdirSync(dirs.out);
  for (const run of ["secret-a", "secret-b"]) {
    const render = join(dirs.out, run + ".mp4");
    writeFileSync(render, run);
    const rows = ["hidden", "missing", "last"].map(brief => ({ brief, render: brief === "missing" ? undefined : render }));
    writeFileSync(join(dirs.results, run + ".json"), JSON.stringify(rows));
  }
  cmp = compare(dirs, "secret-a", "secret-b", copyFileSync).comparison.id;
  file = join(root, "screening notes.json");
  save(report());
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dirs.root, { recursive: true, force: true });
});

it("previews only availability and never records a viewer's pick from a pipe", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await intake(dirs, cmp, file, undefined);
  expect(log.mock.calls.flat()).toEqual([`${cmp} · pass 2 · preview only`, "p1 · ready", "p3 · no choice"]);
  const r = spawnSync(process.execPath, ["--import", "tsx", "bench/run.ts", "intake", cmp, "--file", file, "--pair", "p1"],
    { cwd: PKG_ROOT, env: env(), input: "yes\n", encoding: "utf8" });
  expect(r.status).toBe(2);
  expect(r.stderr).toMatch(/interactive terminal/);
  expect(r.stdout).toBe("");
  expect(existsSync(picks())).toBe(false);
  expect(existsSync(notes())).toBe(false);
});

it("rejects malformed, foreign, missing, duplicate and extra answers without printing private text", async () => {
  for (const change of [
    { comparison: "cmp-1" }, { pass: "2" }, { pass: 3 }, { owner: true }, { answers: [first] },
    { answers: [first, first, last] }, { answers: [first, { ...last, pair: "p2" }] },
    { answers: [first, { ...last, pair: "p999" }] }, { answers: [{ ...first, choice: "left" }, last] },
    { answers: [{ ...first, recall: null }, last] }, { answers: [{ ...first, approve: true }, last] },
  ]) {
    save({ ...report(), ...change });
    await expect(intake(dirs, cmp, file, undefined)).rejects.toThrow(/different comparison|Invalid screening|one answer/);
  }
  writeFileSync(file, "private text");
  await expect(intake(dirs, cmp, file, undefined)).rejects.toThrow(/^Cannot read the screening JSON$/);
  expect(existsSync(picks())).toBe(false);
});

it("verifies the entire pass before preview, even a pair without a pick", async () => {
  writeFileSync(join(dirs.out, "judge", cmp, "p3", "pass-2", "A.mp4"), "replacement");
  await expect(intake(dirs, cmp, file, undefined)).rejects.toThrow(/changed/);
  expect(existsSync(picks())).toBe(false);
});

it("refuses a linked notes destination before writing the vote", () => {
  mkdirSync(join(dirs.out, "judge-notes"));
  symlinkSync(file, notes());
  expect(() => judge(dirs, cmp, "p1", 2, "B", first.note, first.recall)).toThrow(/links/);
  expect(existsSync(join(picks(), "p1-2.json"))).toBe(false);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(report());
});

// Use a real terminal and the CLI on throwaway films. Production has no shortcut to bypass consent.
const terminal = it.skipIf(process.platform !== "linux" || !existsSync("/usr/bin/script"));
function submit(during?: () => void, cancel = false, extra: NodeJS.ProcessEnv = {}) {
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const command = '"$NODE_BIN" --import tsx bench/run.ts intake "$CMP" --file "$NOTES" --pair p1';
    const child = spawn("/usr/bin/script", ["-qefc", command, "/dev/null"], {
      cwd: PKG_ROOT, env: { ...env(), SHELL: "/bin/sh", NODE_BIN: process.execPath, CMP: cmp, NOTES: file, ...extra },
      signal: AbortSignal.timeout(60_000),
    });
    let output = "", replied = false;
    child.stdout.on("data", chunk => {
      output += chunk;
      const request = output.match(/Type "(record [0-9a-f]+)"/);
      if (!replied && request) {
        replied = true;
        during?.();
        child.stdin.write((cancel ? "no" : request[1]) + "\n");
      }
    });
    child.stderr.on("data", chunk => { output += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, output }));
  });
}

terminal("records only the selected answer in reverse order and keeps both fields verbatim and private", async () => {
  const { code, output } = await submit();
  expect(code, output).toBe(0);
  expect(output).toContain("pass 2 · p1 · B");
  expect(output).not.toMatch(/secret-|never submit|\u202e|\x1b\[2J/);
  const words = readFileSync(notes(), "utf8");
  expect(words).not.toContain("\u2028");
  expect(JSON.parse(words)).toMatchObject({ pair: "p1", pass: 2, recall: first.recall, note: first.note });
  const pick = JSON.parse(readFileSync(join(picks(), "p1-2.json"), "utf8"));
  expect(pick.outcome).toBe(readFileSync(video(), "utf8") === "secret-a" ? "left" : "right");
  expect(pick).not.toHaveProperty("note");
  expect(pick).not.toHaveProperty("recall");
  expect(tallyComparison(dirs, cmp).data).toMatchObject({ judged: 1, complete: false });
  expect((await submit()).output).toMatch(/already has a final pick/);
  judge(dirs, cmp, "p3", 1, "tie");
  tallyComparison(dirs, cmp, true);
  expect(readFileSync(join(dirs.results, cmp + ".picks.jsonl"), "utf8")).not.toMatch(/recall|note|First/);
  await expect(intake(dirs, cmp, file, undefined)).rejects.toThrow(/closed/);
});

terminal("cancels without a matching challenge and refuses MCP and result-file writes", async () => {
  expect((await submit(undefined, true)).output).toContain("Cancelled");
  for (const mode of [{ CT_MCP: "1" }, { CT_RESULT_FILE: join(dirs.root, "result") }]) {
    const { code, output } = await submit(undefined, false, mode);
    expect(code).toBe(2);
    expect(output).toContain("interactive terminal");
    expect(output).not.toContain("First");
  }
  expect(existsSync(picks())).toBe(false);
});

terminal.each(["answer", "key", "video"])("detects a changed %s during confirmation", async target => {
  const { code, output } = await submit(() => {
    if (target === "answer") save({ ...report(), answers: [{ ...first, choice: "A" }, last] });
    if (target === "video") writeFileSync(video(), "different video");
    if (target === "key") {
      const key = join(dirs.out, "judge-keys", cmp, "p1.json");
      const value = JSON.parse(readFileSync(key, "utf8"));
      value.first = value.first === "left" ? "right" : "left";
      writeFileSync(key, JSON.stringify(value));
    }
  });
  expect(code, output).toBe(1);
  expect(output).toContain("changed");
  expect(existsSync(picks())).toBe(false);
  expect(existsSync(notes())).toBe(false);
});
