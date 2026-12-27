import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterAll, expect, it, vi } from "vitest";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ct-library-evidence-")));
vi.stubEnv("CT_ROOT", root);
vi.stubEnv("CT_BOARD_REVIEW_DIR", undefined);
const { libraryEvidence } = await import("../src/cli/lib/library-evidence.js");
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const input = { board: "b".repeat(64), scene: "intro", from: 0, to: 24 };
it("rejects paths, ambiguous frame ranges and abbreviated board identities before any read", async () => {
  for (const slug of ["", "projects/film", "../film", "film/..", "."])
    await expect(libraryEvidence(slug, input)).rejects.toThrow("Expected a project slug");
  for (const patch of [{ scene: "../x" }, { board: "b".repeat(8) }, { from: -1 }, { from: 24 }, { to: 0.5 }, { to: Infinity }])
    await expect(libraryEvidence("film", { ...input, ...patch })).rejects.toThrow("Expected a project slug");
});

it("redacts corrupt private inputs and refuses linked projects", async () => {
  const film = join(root, "projects", "broken");
  mkdirSync(film, { recursive: true });
  writeFileSync(join(film, "storyboard.json"), "{PRIVATE_EDITOR_NOTE");
  symlinkSync(film, join(root, "projects", "linked"));
  for (const name of ["broken", "linked"])
    await expect(libraryEvidence(name, input)).rejects.toThrow(/^Current board, animatic or reviewed render evidence is missing, damaged or stale\./);
});

// Operator events here are confined to synthetic board, footage and review fixtures.
it.runIf(process.env.CT_SLOW === "1").each([false, true])(
  "pairs real approved study frames with exact delivery frames and fails closed on tampering (campaign %s)",
  async campaign => {
    const { boardArtifact } = await import("../src/cli/lib/board-artifact.js");
    const { reviewBoard } = await import("../src/cli/lib/board-critique.js");
    const { reviewStatus, saveChoice } = await import("../src/cli/lib/board-decisions.js");
    const { loadCampaign, prepareVariant } = await import("../src/cli/lib/campaign.js");
    const { currentIteration, recordCheck, updateIteration } = await import("../src/cli/lib/store.js");
    const { digest, editorialHash } = await import("../src/cli/lib/review.js");
    const { ffmpeg } = await import("../src/cli/lib/ffmpeg.js");
    const master = campaign ? "campaign" : "master";
    const dir = join(root, "projects", master);
    const secret = "PRIVATE_EDITOR_NOTE";
    const json = (file: string, value: unknown) => writeFileSync(join(dir, file), JSON.stringify(value));
    mkdirSync(join(dir, "board"), { recursive: true });
    json("storyboard.json", {
      title: secret, format: { fps: 24, aspect: "9:16" },
      scenes: [{ id: "intro", duration: 1, intent: secret, text: { word: "Morning" } }],
    });
    json("board/board.json", {
      version: 1,
      panels: [
        { id: "first", scene: "intro", frames: [{ at: "start", place: { word: [10, 30, 50, 12] } }] },
        { id: "second", scene: "intro", frames: [{ at: 0.5, place: { word: [20, 70, 50, 12] } }] },
      ],
    });
    if (campaign) json("campaign.json", {
      aspects: ["9:16"],
      cuts: [{ seconds: 1, intent: "Test", shots: [{ id: "intro", review: [{ at: 0.5, elements: ["word"] }] }] }],
    });
    const slug = campaign ? prepareVariant(master, (await loadCampaign(master))[0]) : master;
    const { stdout } = await promisify(execFile)(process.execPath, [
      "bin/ct.mjs", "animatic", master, ...(campaign ? ["--cut", "1"] : []), "--json",
    ], { env: { ...process.env, CT_ROOT: root } });
    const animatic = JSON.parse(stdout);
    const a = await boardArtifact(master, campaign ? 1 : undefined);
    const clip = { ...input, board: a.digest };
    await reviewBoard(a, JSON.stringify({
      version: 1, project: master, digest: a.digest, independent: true, viewed: true,
      story: secret, originality: secret, keep: secret, disposition: "present",
      panels: a.panels.map(p => ({ panel: p.id, frame: p.from, observation: secret, severity: "keep", change: "" })),
    }));
    const decide = (choice: "approve" | "reject") => saveChoice(a, reviewStatus(a, { scope: "all" }), choice, secret);
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("approve");
    decide("approve");
    for (const patch of [{ scene: "unrelated" }, { to: 25 }])
      await expect(libraryEvidence(slug, { ...clip, ...patch })).rejects.toThrow("inside the named scene");
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("reviewed render");

    const it = currentIteration(slug);
    const file = join(it.dir, "render.mp4");
    const film = await ffmpeg(["-v", "error", "-f", "lavfi", "-i",
      "color=red:s=288x512:r=24:d=1,drawbox=color=blue:t=fill:enable='gte(n,12)'",
      "-threads", "1", "-c:v", "libx264", "-metadata", "title=" + secret, file]);
    expect(film.code, film.stderr).toBe(0);
    const hash = digest(file);
    updateIteration(slug, it.n, { render: { file, draft: false, at: "fixture", digest: hash } });
    writeFileSync(join(it.dir, "review.json"), JSON.stringify({
      hash: it.record.hash, editorial: editorialHash(slug), video: "render.mp4", digest: hash,
    }));
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("reviewed render");
    recordCheck(slug, it.record.hash, []);
    const result = await libraryEvidence(slug, clip);
    expect(result).toMatchObject({ ...clip, render: hash, source: slug, fps: 24 });
    expect(result.digest).toMatch(/^[a-f0-9]{64}$/);
    expect((await libraryEvidence(slug, clip)).digest).toBe(result.digest);
    expect(JSON.stringify({ ...result, still: null, comparison: null })).not.toContain(secret);
    for (const jpg of [result.still, result.comparison]) expect(jpg.includes(secret)).toBe(false);
    expect(await sharp(result.still).metadata()).toMatchObject({ format: "jpeg", width: 360, height: 640 });
    expect(await sharp(result.comparison).metadata()).toMatchObject({ format: "jpeg", width: 724, height: 1928 });
    const pixel = async (jpeg: Buffer, left: number, top: number) =>
      sharp(jpeg).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
    expect((await pixel(result.comparison, 400, 40))[0]).toBeGreaterThan(220);
    expect((await pixel(result.comparison, 400, 700))[2]).toBeGreaterThan(220);
    expect((await pixel(result.still, 30, 30))[2]).toBeGreaterThan(220);
    const single = await libraryEvidence(slug, { ...clip, from: 11, to: 12 });
    expect((await pixel(single.still, 30, 30))[0]).toBeGreaterThan(220);
    expect(single.digest).not.toBe(result.digest);
    decide("reject");
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("approve");
    decide("approve");
    expect((await libraryEvidence(slug, clip)).digest).not.toBe(result.digest);

    const copy = join(root, master + ".mp4");
    renameSync(file, copy);
    symlinkSync(copy, file);
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("reviewed render");
    rmSync(file);
    writeFileSync(file, "overwritten film");
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("reviewed render");
    renameSync(copy, file);
    const original = readFileSync(animatic.video);
    writeFileSync(animatic.video, "overwritten timing study");
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("damaged or stale");
    writeFileSync(animatic.video, original);
    writeFileSync(join(dir, "brief.md"), "changed");
    await expect(libraryEvidence(slug, clip)).rejects.toThrow("damaged or stale");
  }, 120_000,
);
