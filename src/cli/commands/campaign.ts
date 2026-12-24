import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "puppeteer-core";
import { projectDir, rel, stateDir, WORK_ROOT } from "../../paths.js";
import { campaignPlans } from "../../spec/campaign.js";
import { flagBool, flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { screenshotHtml, serveDir, withBrowser } from "../lib/browser.js";
import { sourceHash } from "../../build/hash.js";
import { campaignViewer } from "../lib/campaign-viewer.js";
import { fingerprint, inspectCampaign, prepareVariant } from "../lib/campaign.js";
import type { Command } from "../lib/command.js";
import { ffmpeg, probe } from "../lib/ffmpeg.js";
import { log, step } from "../lib/log.js";
import { buildAndLint } from "../lib/project.js";
import { emitResult } from "../lib/result.js";
import { sheetHtml, type SheetCell } from "../lib/sheet.js";
import { readState } from "../lib/store.js";
import { check } from "./check.js";
import { render } from "./render.js";

async function inspect(browser: Browser, slug: string, dir: string, preview: boolean) {
  const { build, findings } = await buildAndLint(slug, { hf: false });
  if (!build.ok || !build.timeline) throw new Error(findings.map(f => f.message).join("\n"));
  const { width, height } = build.timeline;
  const duration = build.storyboard!.format.campaign!.seconds;
  const server = await serveDir(build.dir);
  const page = await browser.newPage();
  const cells: SheetCell[] = [];
  const sheet = join(dir, slug + ".png");
  try {
    await page.setViewport({ width, height, deviceScaleFactor: (Math.max(width,height) === 1920 ? 736 : 720) / Math.max(width, height) });
    await page.goto(server.url, { waitUntil: "load" });
    await page.waitForFunction(() => "__ct" in window);
    await page.evaluate(() => (window as unknown as { __ct: { ready: Promise<void> } }).__ct.ready);
    findings.push(...await inspectCampaign(page, build, undefined, async time => {
      const src = slug + "-" + cells.length + ".jpg";
      writeFileSync(join(dir, src), await page.screenshot({ type: "jpeg", quality: 93 }));
      cells.push({ src, time });
    }));
    await screenshotHtml(sheetHtml({ title: slug, meta: `${width} × ${height} · ${duration}s`,
      cells, cols: Math.min(4, cells.length), aspect: width/height }), sheet, { browser, width: 1568, baseDir: dir });
    const ok = !findings.some(f => f.severity === "error");
    const movie = preview && ok ? join(dir, slug + ".mp4") : undefined;
    if (movie) {
      const frames = mkdtempSync(join(dir, "frames-"));
      try {
        const fps = 12;
        for (let i = 0; i < duration * fps; i++) {
          await page.evaluate(t => (window as unknown as { __ct: { seek(t: number): void } }).__ct.seek(t), i / fps);
          writeFileSync(join(frames, i + ".jpg"), await page.screenshot({ type: "jpeg", quality: 92 }));
        }
        const result = await ffmpeg(["-v","error","-framerate",String(fps),"-i",join(frames,"%d.jpg"),
          "-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart", movie]);
        if (result.code) throw new Error(result.stderr);
        const info = await probe(movie);
        if (info.frames !== duration * fps) throw new Error("Incomplete preview");
      } finally { rmSync(frames, { recursive: true, force: true }); }
    }
    if (sourceHash(slug).combined !== build.hash) throw new Error("Variant changed during inspection");
    return { ok, sheet, movie, hash: build.hash, findings, checkpoints: cells.map(c => join(dir,c.src)) };
  } finally { await page.close(); await server.close(); }
}

export const campaign: Command = {
  name: "campaign",
  summary: "Build independent edits and inspect campaign safe areas across formats.",
  usage: "ct campaign <project> [--seconds 6] [--aspect 9:16] [--preview | --render]",
  flags: { seconds: "number", aspect: "string", preview: "boolean", render: "boolean" },
  positionals: 1,
  async run(a) {
    const master = requireSlug(a);
    const read = (file: string) => JSON.parse(readFileSync(join(projectDir(master), file), "utf8"));
    const seconds = flagNum(a, "seconds"), aspect = flagStr(a, "aspect");
    const preview = flagBool(a, "preview"), final = flagBool(a, "render");
    if (preview && final) throw new UsageError("Select preview or render");
    if (a.flags.seconds === true || a.flags.aspect === true) throw new UsageError("Specify a cut length or aspect");
    const revision = fingerprint(projectDir(master));
    const plans = campaignPlans(read("storyboard.json"), read("campaign.json"))
      .filter(p => (seconds === undefined || p.seconds === seconds) && (aspect === undefined || p.aspect === aspect));
    if (!plans.length) throw new UsageError("No matching campaign variants");
    const root = join(stateDir(master), "campaign");
    mkdirSync(root, { recursive: true });
    const dir = mkdtempSync(join(root, "run-"));
    const report = join(dir, "campaign.json");
    const variants: Array<{ slug?: string; seconds: number; aspect: string; ok: boolean;
      sheet?: string; movie?: string; error?: string; delivery?: string; hash?: string }> = [];
    const mode = final ? "render" : preview ? "preview" : "inspect";
    let viewer: string | undefined;
    const data = () => ({ master, revision, mode, variants, viewer });
    const save = () => writeFileSync(report, JSON.stringify(data(), null, 2) + "\n");
    await withBrowser(async browser => {
      for (const plan of plans) {
        const row = { seconds: plan.seconds, aspect: plan.aspect };
        let slug: string | undefined;
        try {
          if (fingerprint(projectDir(master)) !== revision) throw new Error("Master changed during campaign. Run again.");
          slug = prepareVariant(master, plan);
          if (fingerprint(projectDir(master)) !== revision) throw new Error("Master changed while copying. Run again.");
          step(slug);
          const result = await inspect(browser, slug, dir, preview);
          const error = result.findings.filter(f => f.severity === "error").map(f => f.message).join(", ");
          variants.push({ ...row, slug, ...result, error: error || undefined });
        } catch (e) { variants.push({ ...row, slug, ok: false, error: (e as Error).message }); }
        save();
      }
    });
    if (variants.some(v => v.movie)) {
      viewer = join(dir, "index.html");
      writeFileSync(viewer, campaignViewer(variants));
      log(rel(viewer));
      save();
    }
    // Release still needs a review and scores for each individual encode.
    if (final) for (const v of variants) {
      if (!v.ok || !v.slug) continue;
      const args = { _: [v.slug], flags: { deep: true } };
      try {
        if (sourceHash(v.slug).combined !== v.hash) throw new Error("Variant changed after inspection");
        if (await check.run(args)) throw new Error("Deep check failed");
        if (await render.run(args)) throw new Error("Render failed");
        const it = readState(v.slug).iterations.at(-1);
        if (!it?.render || it.render.draft || it.hash !== v.hash) throw new Error("Missing matching final encode");
        v.delivery = join(WORK_ROOT, it.render.file);
      } catch (e) { v.ok = false; v.error = (e as Error).message; }
      save();
    }
    const ok = variants.every(v => v.ok);
    for (const v of variants) log(`${v.ok ? "✔" : "✖"} ${v.slug ?? v.seconds + "s " + v.aspect} ${v.error ?? ""}`);
    log(rel(report));
    emitResult({ ...data(), ok, report, images: variants.flatMap(v => v.sheet ? [v.sheet] : []) }, true);
    return ok ? 0 : 1;
  },
};
