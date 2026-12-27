import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PKG_ROOT } from "../src/paths.js";
import { conceptSetSchema } from "../src/spec/concepts.js";

const fixture = join(PKG_ROOT, "bench/concepts/ledgerly");
const slug = "ledgerly";
const text = (p: string) => readFileSync(p, "utf8");
const manifest = conceptSetSchema.parse(JSON.parse(text(join(fixture, "concepts.json"))));
let root: string, project: string, source: string;
let api: typeof import("../src/cli/lib/concepts.js");
let run: (flags: Record<string, string | boolean>) => Promise<number>;

function data(name: string, value: unknown) {
  const file = join(root, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}
function draft(digest: string, choice = "decision", reason = "Private test response") {
  return data("draft.json", { version: 1, digest, choice, reason });
}
function review(digest: string, patch: object = {}) {
  const routes = manifest.routes.map(({ id }) => ({
    id, specificity: "Test specific to " + id, logoSwap: "Brand test " + id, recall: "Recall " + id,
    surprise: "Surprise " + id, weakness: "Private critique " + id, verdict: "present",
  }));
  return data("review.json", { version: 1, digest, independent: true, watched: true, routes, ...patch });
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ct-screen-")));
  vi.resetModules();
  vi.stubEnv("CT_ROOT", root);
  vi.stubEnv("CT_MEMORY_HOME", join(root, "memory"));
  for (const key of ["CT_MCP", "CT_MEMORY_MCP", "CT_RESULT_FILE", "CT_MEMORY"]) vi.stubEnv(key, undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  project = join(root, "projects", slug);
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "brief.md"), "Shared source brief. Private internal footnote.");
  source = data("concepts.json", manifest);
  for (const r of manifest.routes) writeFileSync(join(root, r.clip), r.clip);
  const media = await import("../src/cli/lib/concept-media.js");
  vi.spyOn(media, "inspectStudies").mockReturnValue(manifest.routes.map(r => Buffer.from("Poster " + r.id)));
  const { concepts } = await import("../src/cli/commands/concepts.js");
  run = flags => concepts.run({ _: [slug], flags });
  api = await import("../src/cli/lib/concepts.js");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("offers an upstream brief without a storyboard and keeps recall private, opt-in and separate from the template", async () => {
  const memory = await import("../src/cli/lib/memory.js");
  const recall = vi.spyOn(memory, "recallMemory").mockReturnValue([
    { id: "p-test", scope: "personal", tags: [], statement: "Private reference", exception: "Small screens" },
  ]);
  const baseline = api.conceptBrief(slug);
  expect(baseline.prompts).toHaveLength(3);
  expect(baseline.template.routes).toHaveLength(3);
  expect(baseline).not.toHaveProperty("memory");
  expect(recall).not.toHaveBeenCalled();
  const personal = api.conceptBrief(slug, ["dashboard"]);
  expect(recall).toHaveBeenCalledWith(slug, ["dashboard"]);
  expect(personal.challenges?.[0].id).toBe("p-test");
  expect(personal.template).toEqual(baseline.template);
  vi.stubEnv("CT_MEMORY", "off");
  expect(api.conceptBrief(slug, []).memory).toEqual([]);
  expect(recall).toHaveBeenCalledTimes(1);
  vi.stubEnv("CT_MCP", "1");
  await expect(run({ brief: true, memory: true })).rejects.toThrow("CT_MEMORY_MCP");
  await expect(run({ unattended: "file" })).rejects.toThrow("MCP");
  vi.stubEnv("CT_MEMORY_MCP", "1");
  expect(await run({ brief: true, memory: true })).toBe(0);
  expect(console.log).not.toHaveBeenCalled();
});

it("refuses ambiguous modes, piped votes and private-state redirects before reading drafts", async () => {
  await expect(run({ tags: "dashboard" })).rejects.toThrow("--memory");
  await expect(run({ memory: true, file: source })).rejects.toThrow("--brief");
  await expect(run({ file: source, review: source })).rejects.toThrow("one concept operation");
  await expect(run({ choice: source, unattended: source })).rejects.toThrow("one concept operation");
  vi.stubEnv("CT_RESULT_FILE", join(root, "result.json"));
  await expect(run({ choice: "missing" })).rejects.toThrow("interactive");
  expect(console.log).not.toHaveBeenCalled();
  symlinkSync(root, join(project, ".continuity"), "dir");
  expect(() => api.screen(slug, source)).toThrow(/links/);
  expect(existsSync(join(root, "concepts"))).toBe(false);
});

it("refuses Git-visible screenings and decisions even when existing files become exposed later", () => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  expect(() => api.screen(slug, source)).toThrow("ignored");
  const rules = join(root, ".gitignore");
  writeFileSync(rules, "projects/*/.continuity/*\n");
  const { digest } = api.screen(slug, source);
  api.reviewConcepts(slug, review(digest));
  const pending = api.prepareChoice(slug, draft(digest), "agent");
  writeFileSync(rules, "projects/*/.continuity/concepts/\n");
  expect(pending.save).toThrow("ignored");
  expect(git("status", "--porcelain", "--", "projects/ledgerly/.continuity/")).toBe("");
  expect(existsSync(join(project, ".continuity/decisions.jsonl"))).toBe(false);
});

it("preserves all three studies privately, holds for critique, handles a rejection and develops only the selected idea", async () => {
  const { digest, page, template } = api.screen(slug, source);
  expect(text(page)).not.toContain("Private internal footnote");
  expect(JSON.parse(text(template))).toMatchObject({ watched: false, independent: false, digest });
  expect(() => api.prepareChoice(slug, draft(digest), "agent")).toThrow("independent");
  expect(() => api.reviewConcepts(slug, review("0".repeat(64)))).toThrow("does not match");
  expect(api.reviewConcepts(slug, review(digest, { watched: false, sampled: true })).stage).toBe("needs-playback");
  expect(() => api.prepareChoice(slug, draft(digest), "agent")).toThrow("Sampled");
  const flagged = JSON.parse(text(review(digest)));
  Object.assign(flagged.routes[0], { verdict: "revise", alternative: "Test another interaction." });
  api.reviewConcepts(slug, data("revise.json", flagged));
  expect(() => api.prepareChoice(slug, draft(digest, "futures"), "agent")).toThrow("flagged");
  expect(await run({ unattended: draft(digest, "none") })).toBe(0);
  expect(api.conceptStatus(slug).stage).toBe("rejected");
  expect(() => api.develop(slug, "launch")).toThrow("Choose one");
  api.reviewConcepts(slug, review(digest));
  expect(() => api.prepareChoice(slug, draft("0".repeat(64)), "agent")).toThrow("does not match");
  expect(() => api.prepareChoice(slug, draft(digest, "decision", "  "), "agent")).toThrow("reason");
  expect(() => api.prepareChoice(slug, draft(digest, "unlisted"), "agent")).toThrow("Choose a route");
  expect(await run({ unattended: draft(digest, "rewind") })).toBe(0);
  expect(api.conceptStatus(slug).decision).toMatchObject({ by: "agent", choice: "rewind" });
  expect(() => api.develop(slug, slug)).toThrow("fresh");
  expect(() => api.develop(slug, "Bad.v2")).toThrow("fresh");
  const result = api.develop(slug, "film");
  const dir = join(root, "projects/film");
  expect(result).toMatchObject({ dir, choice: "rewind", by: "agent" });
  expect(text(join(dir, "treatment.md"))).toContain("Five more months");
  expect(JSON.parse(text(join(dir, "storyboard.json"))).theme).toBe("litt-light");
  for (const file of [page, join(dir, "treatment.md"), join(dir, "direction.json"), join(dir, "storyboard.json")])
    expect(text(file)).not.toMatch(/Private (test response|critique)/);
  expect(text(join(dir, "treatment.md"))).not.toMatch(/The decision|Two futures/);
  expect(existsSync(join(project, "direction.json"))).toBe(false);
  expect(existsSync(join(dir, ".continuity"))).toBe(false);
  const { evidenceList } = await import("../src/cli/lib/memory.js");
  expect(evidenceList(slug)).toEqual([]);
});

it("protects the confirmed owner choice across critique changes, concurrent decisions and re-imports", async () => {
  const { digest } = api.screen(slug, source);
  const file = review(digest);
  api.reviewConcepts(slug, file);
  const path = draft(digest, "none");
  const changed = api.prepareChoice(slug, path, "owner");
  draft(digest, "decision");
  expect(changed.save).toThrow("draft changed");
  const first = api.prepareChoice(slug, path, "owner");
  api.reviewConcepts(slug, file);
  expect(first.save).toThrow("changed");
  draft(digest, "none");
  const other = api.prepareChoice(slug, path, "owner");
  expect(api.prepareChoice(slug, path, "owner").save()).toMatchObject({ by: "owner", id: "d1" });
  expect(other.save).toThrow("changed");
  const { evidenceList } = await import("../src/cli/lib/memory.js");
  expect(evidenceList(slug)).toEqual([{ id: "d1", kind: "concept" }]);
  api.reviewConcepts(slug, file);
  expect(api.conceptStatus(slug).decision).toBeNull();
  expect(() => api.prepareChoice(slug, draft(digest), "agent")).toThrow("owner");
  const next = api.screen(slug, source);
  api.reviewConcepts(slug, review(next.digest));
  expect(() => api.prepareChoice(slug, draft(digest), "owner")).toThrow("does not match");
  expect(() => api.prepareChoice(slug, draft(next.digest), "agent")).toThrow("owner");
});

it("rechecks the brief, product, media, page and critique before production", () => {
  mkdirSync(join(project, "assets"));
  const product = data("projects/ledgerly/assets/product.json", { version: 1 });
  const { digest, page, studies } = api.screen(slug, source);
  const judged = api.reviewConcepts(slug, review(digest));
  api.prepareChoice(slug, draft(digest), "agent").save();
  for (const path of [join(project, "brief.md"), product, page, studies[0].clip, studies[1].poster, judged.review!]) {
    const original = text(path);
    writeFileSync(path, original.replace(/./, "x"));
    expect(() => api.develop(slug, "film")).toThrow();
    expect(existsSync(join(root, "projects/film"))).toBe(false);
    writeFileSync(path, original);
  }
  expect(api.conceptStatus(slug).decision?.by).toBe("agent");
});

it.runIf(process.env.CT_SLOW === "1")("runs real FFmpeg and CLI through a fresh, lintable production project", () => {
  const cmd = (...args: string[]) => spawnSync(process.execPath, [join(PKG_ROOT, "bin/ct.mjs"), ...args], { encoding: "utf8" });
  const ct = (...args: string[]) => {
    const result = cmd(...args);
    expect(result.status, result.stderr + result.stdout.slice(0, 500)).toBe(0);
    return JSON.parse(result.stdout);
  };
  const names = [join(root, "decision.mp4"), join(root, "rewind.mp4")];
  cpSync(fixture, root, { recursive: true });
  execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", ["-y", "-v", "error", "-i", join(fixture, "decision.mp4"),
    "-c", "copy", "-metadata", "comment=PrivateFilmSource", names[0]]);
  const { digest, studies } = ct("concepts", slug, "--file", source);
  expect(readFileSync(names[0]).includes("PrivateFilmSource")).toBe(true);
  expect(readFileSync(studies[0].clip).includes("PrivateFilmSource")).toBe(false);
  copyFileSync(names[0], names[1]);
  const duplicate = cmd("concepts", slug, "--file", source);
  expect(duplicate.status).toBe(2);
  expect(duplicate.stdout).toContain("repeats");
  execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i",
    "color=black:s=320x180:r=30:d=5", "-c:v", "libx264", "-pix_fmt", "yuv420p", names[0]]);
  const still = cmd("concepts", slug, "--file", source);
  expect(still.status).toBe(2);
  expect(still.stdout).toContain("moving interaction");
  expect(ct("concepts", slug, "--review", review(digest)).revise).toEqual([]);
  expect(ct("concepts", slug, "--unattended", draft(digest)).by).toBe("agent");
  ct("concepts", slug, "--develop", "production");
  expect(ct("lint", "production", "--storyboard", "--json").ok).toBe(true);
  expect(cmd("direction", "production", "--launch").status).toBe(0);
  const board = cmd("board", "production");
  expect(board.status, board.stderr + board.stdout).toBe(0);
  expect(board.stdout).toContain("Board ");
}, 180_000);
