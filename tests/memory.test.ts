/** Synthetic Ledgerly exercise. CT_ROOT and the entire preference library live outside this checkout. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Action } from "../src/cli/lib/memory.js";

const pkg = dirname(dirname(fileURLToPath(import.meta.url)));
const bin = join(pkg, "bin/ct.mjs");
const base = mkdtempSync(join(realpathSync(tmpdir()), "ct-recall-"));
const root = join(base, "owner");
const statement = "Keep the affected metric in view while the control moves.";
const quote = "I saw what changed without reading the whole dashboard.";
const project = (slug: string) => join(root, "projects", slug);
const file = (slug: string) => join(project(slug), ".continuity", "decisions.jsonl");
let m: typeof import("../src/cli/lib/memory.js");
let sourceHash: typeof import("../src/build/hash.js").sourceHash;
let home: string;

beforeAll(async () => {
  vi.stubEnv("CT_ROOT", root);
  vi.stubEnv("CT_MEMORY", undefined);
  vi.stubEnv("CT_MCP", undefined);
  vi.stubEnv("CT_RESULT_FILE", undefined);
  mkdirSync(root);
  m = await import("../src/cli/lib/memory.js");
  ({ sourceHash } = await import("../src/build/hash.js"));
});

function seed(slug: string, records: unknown[]) {
  mkdirSync(dirname(file(slug)), { recursive: true });
  writeFileSync(file(slug), records.map(r => JSON.stringify(r)).join("\n") + "\n");
}

const feedback = { id: "d1", kind: "feedback", by: "owner", words: quote, at: "2026-03-05T00:00:00.000Z" };
beforeEach(() => {
  home = mkdtempSync(join(base, "library-"));
  vi.stubEnv("CT_MEMORY_HOME", home);
  vi.stubEnv("CT_MEMORY", undefined);
  for (const slug of ["runway", "cash-flow", "other"]) {
    seed(slug, [feedback]);
    writeFileSync(join(project(slug), "storyboard.json"), JSON.stringify({
      title: "Illustrative forecast", format: { aspect: "16:9" }, scenes: [{ id: "one", intent: "Adjust a date", duration: 2 }],
    }));
  }
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});
const act = (slug: string, action: Action) => m.applyChange(slug, action, m.previewChange(slug, action));
const link = (slug: string, brand = "ledgerly") => act(slug, { kind: "link", brand });
const proposal = () => m.proposeMemory("runway", "d1", "brand", statement, ["dashboard"], "A teaser without a demo");
const saved = () => readFileSync(join(home, "memory.json"), "utf8");

it("transfers one approved framing decision to a new brief, then forgets it without changing either film", () => {
  const sources = () => ["runway", "cash-flow"].map(s => sourceHash(s));
  const before = sources();
  const recall = (slug: string) => m.recallMemory(slug, ["dashboard", "finance"]);
  expect(recall("cash-flow")).toEqual([]);
  expect(() => proposal()).toThrow(/link/i);
  link("runway");
  link("cash-flow");
  link("other", "ledgerly-labs");
  const id = proposal();
  expect(recall("cash-flow")).toEqual([]);
  expect(m.inspectMemory("cash-flow").pending).toEqual([]);
  expect(() => act("cash-flow", { kind: "approve", id })).toThrow();
  expect(act("runway", { kind: "approve", id })).toBe(id);
  expect(recall("cash-flow")).toEqual([{ id, scope: "brand", statement, tags: ["dashboard"], exception: "A teaser without a demo" }]);
  expect(m.recallMemory("cash-flow", ["teaser"])).toEqual([]);
  expect(saved()).not.toContain(quote);
  expect(saved()).not.toContain("runway");
  expect(recall("other")).toEqual([]);
  expect(() => act("other", { kind: "revoke", id })).toThrow();
  act("cash-flow", { kind: "unlink" });
  expect(recall("cash-flow")).toEqual([]);
  link("cash-flow");
  vi.stubEnv("CT_MEMORY", "off");
  expect(recall("cash-flow")).toEqual([]);
  vi.stubEnv("CT_MEMORY", undefined);
  expect(recall("cash-flow")).toHaveLength(1);
  act("runway", { kind: "revoke", id });
  expect(recall("cash-flow")).toEqual([]);
  expect(saved()).not.toContain(statement);
  expect(readFileSync(file("runway"), "utf8")).toContain(quote);
  expect(sources()).toEqual(before);
});

it("does not grant a replacement project access to its predecessor's brand", () => {
  link("runway");
  link("cash-flow");
  act("runway", { kind: "approve", id: proposal() });
  expect(m.recallMemory("cash-flow", ["dashboard"])).toHaveLength(1);
  rmSync(project("cash-flow"), { recursive: true });
  seed("cash-flow", [feedback]);
  expect(m.inspectMemory("cash-flow")).toEqual({ brand: null, active: [], pending: [] });
  expect(m.recallMemory("cash-flow", ["dashboard"])).toEqual([]);
});

it("limits the director to three matching references and prioritizes specific brand guidance", () => {
  link("runway");
  for (const tags of [[], ["dashboard"], ["dashboard", "demo"], ["demo"]]) {
    const id = m.proposeMemory("runway", "d1", "personal", "General framing for " + (tags.join(" and ") || "launches"), tags);
    act("runway", { kind: "approve", id });
  }
  act("runway", { kind: "approve", id: proposal() });
  const result = m.recallMemory("runway", ["dashboard", "demo"]);
  expect(result).toHaveLength(3);
  expect(result[0].scope).toBe("brand");
  expect(result[1].tags).toHaveLength(2);
  expect(m.recallMemory("other", ["demo"])).toHaveLength(2);
  expect(m.recallMemory("other", [])).toHaveLength(1);
});

it("excludes agent decisions, missing reasons and deferrals, while keeping a human's reasons for a tie", () => {
  const cut = { hash: "test", iteration: 1 };
  const pick = { ...feedback, kind: "pick", options: [cut, cut], outcome: "tie" };
  seed("runway", [{ ...pick, by: "agent" }, { ...pick, id: "d2", words: null }, { ...pick, id: "d3", outcome: "later" }, { ...pick, id: "d4" }]);
  expect(m.evidenceList("runway")).toEqual([{ id: "d4", kind: "pick" }]);
  for (const id of ["d1", "d2", "d3", "v1"])
    expect(() => m.proposeMemory("runway", id, "personal", statement, [])).toThrow(/owner/);
  expect(() => m.proposeMemory("runway", "d4", "personal", quote, [])).toThrow(/quote/);
  const draft = (s: string) => m.proposeMemory("runway", "d4", "personal", s, []);
  const id = draft(statement);
  expect(() => draft(statement.toLowerCase())).toThrow(/already/);
  draft("A second idea");
  draft("A third idea");
  expect(() => draft("A fourth idea")).toThrow(/three/);
  act("runway", { kind: "dismiss", id });
  expect(m.inspectMemory("runway").pending).toHaveLength(2);
  expect(m.recallMemory("runway", [])).toEqual([]);
});

it("rechecks the exact wording and source at confirmation and refuses damaged or linked evidence", () => {
  link("runway");
  const id = proposal();
  const action: Action = { kind: "approve", id };
  const preview = m.previewChange("runway", action);
  seed("runway", [{ ...feedback, words: "Changed after preview" }]);
  expect(() => m.applyChange("runway", action, preview)).toThrow(/changed/);
  seed("runway", [feedback, feedback]);
  expect(() => m.evidenceList("runway")).toThrow(/duplicate/);
  seed("runway", [feedback]);
  const db = join(home, "memory.json");
  writeFileSync(db, saved().replace(statement, "Different lesson"));
  expect(() => m.applyChange("runway", action, preview)).toThrow(/edited/);
  expect(m.recallMemory("runway", ["dashboard"])).toEqual([]);
  mkdirSync(dirname(file("linked")), { recursive: true });
  symlinkSync(file("runway"), file("linked"));
  expect(() => m.evidenceList("linked")).toThrow(/links/);
});

it("refuses confirmation by pipe, MCP or result file without disclosing any quoted words", () => {
  link("runway");
  const id = proposal();
  const before = saved();
  const result = join(home, "result.json");
  for (const extra of [{}, { CT_MCP: "1" }, { CT_RESULT_FILE: result }]) {
    const r = spawnSync(process.execPath, [bin, "memory", "approve", "runway", id], {
      env: { ...process.env, ...extra }, encoding: "utf8", input: "yes\n",
    });
    expect(r.status).toBe(2);
    expect(r.stdout + r.stderr).not.toContain(quote);
  }
  expect(existsSync(result)).toBe(false);
  expect(saved()).toBe(before);
});

// Exercise the actual CLI and random challenge against anonymous fixtures only.
function terminal(args: string[], confirm: boolean, directory = home) {
  return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, CT_MEMORY_HOME: directory, SHELL: "/bin/sh" };
    const cmd = [process.execPath, bin, "memory", ...args].map((s, i) => {
      env["ARG" + i] = s;
      return '"$ARG' + i + '"';
    }).join(" ");
    const child = spawn("/usr/bin/script", ["-qefc", cmd, "/dev/null"], { env, signal: AbortSignal.timeout(45_000) });
    let output = "", replied = false;
    child.stdout.on("data", chunk => {
      output += chunk;
      const challenge = output.match(/Type "([a-z]+ [a-f0-9]+)"/);
      if (!replied && challenge) {
        replied = true;
        child.stdin.write((confirm ? challenge[1] : "cancel") + "\n");
      }
    });
    child.stderr.on("data", chunk => { output += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, output }));
  });
}

it.skipIf(process.platform !== "linux" || !existsSync("/usr/bin/script"))("requires fresh consent for a sanitized transfer", async () => {
  const id = m.proposeMemory("runway", "d1", "personal", statement, ["dashboard"]);
  const args = ["approve", "runway", id];
  const cancelled = await terminal(args, false);
  expect(cancelled.output).toContain(quote);
  expect(cancelled.output).toContain("Cancelled");
  expect(m.recallMemory("other", ["dashboard"])).toEqual([]);
  const accepted = await terminal(args, true);
  expect(accepted.code, accepted.output).toBe(0);
  const exported = await terminal(["export", "runway", id], true);
  expect(exported.code, exported.output).toBe(0);
  const path = join(home, id + ".json");
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, scope: { kind: "personal" }, tags: ["dashboard"], statement });
  const fresh = mkdtempSync(join(base, "fresh-"));
  const imported = await terminal(["import", "cash-flow", "--file", path], true, fresh);
  expect(imported.code, imported.output).toBe(0);
  vi.stubEnv("CT_MEMORY_HOME", fresh);
  expect(m.recallMemory("other", ["dashboard"])[0].statement).toBe(statement);
  expect((await terminal(["import", "cash-flow", "--file", path], true, fresh)).code).not.toBe(0);
});
