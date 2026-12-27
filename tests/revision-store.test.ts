import { randomUUID } from "node:crypto";
import {
  appendFileSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

// Import the store only after pointing the package at our throwaway workspace.
let store: typeof import("../src/cli/lib/revision-store.js");
type Event = Parameters<typeof store.record>[2];
const previous = process.env.CT_ROOT;
const root = mkdtempSync(join(tmpdir(), "ct-revision-store-"));
const slug = "film", candidate = "edit-film-revision-0123456789ab";
const dir = join(root, "projects", slug, ".continuity");
const log = join(dir, "revisions.jsonl");
const digest = "d".repeat(64);
const base = { slug, iteration: 4, source: "a".repeat(12), editorial: "-/-", render: digest, draft: true };
const request = { version: 1 as const, locks: [{ kind: "picture" as const, scene: "dial", to: 25 }], edits: [] };
const pin = { kind: "pin", by: "owner", base, request, planning: null } satisfies Event;
const create = { kind: "create", candidate, pin: null, request, base, storyboard: digest } satisfies Event;
const verify = { kind: "verify", candidate, film: { ...base, slug: candidate }, comparison: randomUUID(), ok: true, digest } satisfies Event;
const undo = { kind: "undo", candidate } satisfies Event;
const history = () => store.history(slug);
const save = (change: Event) => store.record(slug, history().head, change, () => {});

beforeAll(async () => {
  process.env.CT_ROOT = root;
  expect((await import("../src/paths.js")).WORK_ROOT).toBe(root);
  store = await import("../src/cli/lib/revision-store.js");
});
beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
});
afterAll(() => {
  if (previous === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previous;
  rmSync(root, { recursive: true, force: true });
});

it("replays an owner pin, extra candidate locks, repeated comparisons, withdrawal and unlock", () => {
  const id = save(pin);
  save({ ...create, pin: id, request: { ...request, locks: [...request.locks, { kind: "audio", scene: "dial" }] } });
  save(verify);
  expect(history().results.get(candidate)?.ok).toBe(true);
  save({ ...verify, comparison: randomUUID(), ok: false });
  expect(history().results.get(candidate)?.ok).toBe(false);
  save(undo);
  expect(history().candidates.size).toBe(0);
  expect(history().results.size).toBe(0);
  save({ kind: "unlock", by: "owner", pin: id });
  expect(history().pin).toBeUndefined();
  expect(readFileSync(log, "utf8").trimEnd().split("\n")).toHaveLength(6);
  if (process.platform !== "win32") expect(statSync(log).mode & 0o777).toBe(0o600);
});

it("refuses invalid events before writing, including an edited pin or omission of a pinned interval", () => {
  expect(() => save({ ...pin, request: { ...request, edits: [{ scene: "dial", frames: 1 }] } })).toThrow(/pin/);
  expect(() => save({ ...pin, base: { ...base, slug: "other" } })).toThrow(/project/);
  expect(() => save(verify)).toThrow(/verification/);
  expect(() => save(undo)).toThrow(/undo/);
  expect(existsSync(log)).toBe(false);
  const id = save(pin);
  const original = readFileSync(log);
  expect(() => save(pin)).toThrow(/pin/);
  expect(() => save({ kind: "unlock", by: "owner", pin: randomUUID() })).toThrow(/unlock/);
  expect(() => save(create)).toThrow(/pin/);
  expect(() => save({ ...create, pin: id, base: { ...base, iteration: 5 } })).toThrow(/pin/);
  expect(() => save({ ...create, pin: id, request: { ...request, locks: [{ ...request.locks[0], to: 24 }] } })).toThrow(/pin/);
  expect(readFileSync(log)).toEqual(original);
});

it("never substitutes another film, draft quality, comparison or candidate for the original", () => {
  save(create);
  expect(() => save({ ...verify, film: base })).toThrow(/verification/);
  expect(() => save({ ...verify, film: { ...verify.film, draft: false } })).toThrow(/verification/);
  save(verify);
  expect(() => save(verify)).toThrow(/verification/);
  save(pin);
  expect(() => save({ ...verify, comparison: randomUUID() })).toThrow(/verification/);
  save(undo); // Stale candidates can still be withdrawn.
  expect(() => save(undo)).toThrow(/undo/);
  expect(() => save(create)).toThrow(/Reused/);
});

it("rejects malformed or reordered history even when the last record has no successor", () => {
  const id = save(pin);
  const first = readFileSync(log, "utf8");
  const next = { id: randomUUID(), previous: history().head, at: new Date().toISOString(), event: { ...create, pin: id } };
  for (const [patch, message] of [
    [{ id }, /duplicated/],
    [{ previous: null }, /order/],
    [{ event: create }, /pin/],
    [{ event: verify }, /verification/],
  ] as const) {
    writeFileSync(log, first + JSON.stringify({ ...next, ...patch }) + "\n");
    expect(history).toThrow(message);
  }
  writeFileSync(log, first.trimEnd());
  expect(history).toThrow(/Incomplete/);
  for (const line of ['{"text":PRIVATE_MARKER}', '{"PRIVATE_MARKER":1}']) {
    writeFileSync(log, first + line + "\n");
    expect(history).toThrow(/^Invalid revision history at line 2\. Recover it before continuing\.$/);
  }
});

it("rejects a stale head and detects log replacement during the evidence check", () => {
  const id = save(pin);
  expect(() => store.record(slug, null, create, () => {})).toThrow(/history changed/);
  const original = readFileSync(log);
  expect(() => store.record(slug, history().head, { ...create, pin: id }, () => {
    renameSync(log, log + ".old");
    writeFileSync(log, original, { mode: 0o600 });
  })).toThrow(/history changed/);
  expect(readFileSync(log)).toEqual(original);
  expect(() => store.record(slug, history().head, { ...create, pin: id }, () => {
    appendFileSync(log, "unexpected\n");
  })).toThrow(/history changed/);
});

it.skipIf(process.platform === "win32")("refuses linked logs and files readable by other users", () => {
  const id = save(pin);
  const original = readFileSync(log);
  chmodSync(log, 0o644);
  expect(history).toThrow(/file owner/);
  chmodSync(log, 0o600);
  linkSync(log, log + ".copy");
  expect(history).toThrow(/links/);
  rmSync(log + ".copy");
  expect(() => store.record(slug, history().head, { ...create, pin: id }, () => {
    renameSync(log, log + ".private");
    symlinkSync(log + ".private", log);
  })).toThrow();
  expect(readFileSync(log + ".private")).toEqual(original);
});
