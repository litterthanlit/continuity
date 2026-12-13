import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildProject } from "../../build/build.js";
import { buildDir, projectDir, rel, stateDir } from "../../paths.js";
import { directionSchema, profileName, profiles } from "../../themes/direction.js";
import { flagNum, flagStr, requireSlug, sceneFlag, UsageError } from "../lib/args.js";
import { screenshotHtml, serveDir, withBrowser } from "../lib/browser.js";
import type { Command } from "../lib/command.js";
import { ffmpeg } from "../lib/ffmpeg.js";
import { log, warn } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { sheetHtml, type SheetCell } from "../lib/sheet.js";

export const direction: Command = {
  name: "direction",
  summary: "List art directions or compare two treatments on one real scene (3s silent pilots).",
  usage: "ct direction [<project> --scene <id> --a cinematic --b enterprise [--at localSeconds] [--theme-a litt-dark --theme-b litt-light]]",
  async run(a) {
    if (!a._.length) {
      log(JSON.stringify(profiles, null, 2));
      emitResult({ profiles });
      return 0;
    }
    const slug = requireSlug(a);
    const scene = sceneFlag(a);
    if (!scene) throw new UsageError("choose a pilot with --scene");
    const start = flagNum(a, "at") ?? 0;
    const source = join(projectDir(slug), "direction.json");
    const base = existsSync(source) ? directionSchema.parse(JSON.parse(readFileSync(source, "utf8"))) :
      { theme: undefined, hook: "Pilot", action: "Pilot", payoff: "Pilot", reason: "Preview", claims: [] };
    const choices = ["a", "b"].map(key => directionSchema.parse({
      ...base, profile: profileName.parse(flagStr(a, key)), theme: flagStr(a, "theme-" + key) ?? base.theme,
    }));
    if (choices[0].profile === choices[1].profile && choices[0].theme === choices[1].theme) throw new UsageError("choose distinct treatments");
    const dir = join(stateDir(slug), "pilots", scene);
    mkdirSync(dir, { recursive: true });
    const cells: SheetCell[] = [];
    const clips: string[] = [];
    const image = join(dir, "comparison.png");
    await withBrowser(async browser => {
      let aspect = 1;
      for (const [index, choice] of choices.entries()) {
        const key = index ? "b" : "a";
        const b = await buildProject(slug, { only: scene, outDir: buildDir(slug + "~pilot-" + key), previewDirection: choice });
        const win = b.timeline?.scenes.find(s => s.scene === scene);
        if (!b.ok || !b.timeline || !win) throw new Error("Cannot build pilot " + scene + ": " + b.findings.map(f => f.message).join("\n"));
        if (start < 0 || start >= win.duration) throw new UsageError("--at must be inside the pilot scene");
        const { width, height } = b.timeline;
        aspect = width / height;
        const fps = 15;
        const count = Math.ceil(Math.min(3, win.duration - start) * fps);
        const frame = (i: number) => key + "-" + i + ".jpg";
        const server = await serveDir(b.dir);
        const page = await browser.newPage();
        try {
          await page.setViewport({ width, height, deviceScaleFactor: Math.min(1, 960 / Math.max(width, height)) });
          await page.goto(server.url, { waitUntil: "load" });
          await page.waitForFunction(() => "__ct" in window);
          await page.evaluate(() => (window as unknown as { __ct: { ready: Promise<void> } }).__ct.ready);
          for (let i = 0; i < count; i++) {
            await page.evaluate(t => (window as unknown as { __ct: { seek(t: number): void } }).__ct.seek(t), win.start + start + i / fps);
            writeFileSync(join(dir, frame(i)), await page.screenshot({ type: "jpeg", quality: 92 }));
          }
        } finally {
          await page.close();
          await server.close();
        }
        for (const fraction of [0.1, 0.4, 0.75, 1]) {
          const i = Math.round(fraction * (count - 1));
          cells.push({ src: frame(i), time: start + i / fps, label: key.toUpperCase() + " · " + choice.profile });
        }
        const clip = join(dir, key + ".mp4");
        const r = await ffmpeg(["-y", "-v", "error", "-framerate", String(fps), "-i", join(dir, key + "-%d.jpg"), "-frames:v", String(count), "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p", clip]);
        if (r.code) throw new Error(r.stderr);
        clips.push(clip);
      }
      await screenshotHtml(sheetHtml({ title: scene + " · direction test", meta: "Local scene times · 15 fps", cells, cols: 4, aspect }), image, { browser, width: 1568, baseDir: dir });
    });
    const identical = cells.slice(0, 4).every((c, i) => readFileSync(join(dir, c.src)).equals(readFileSync(join(dir, cells[i + 4].src))));
    if (identical) warn("Sampled frames match. Vary layout and motion using ctx.direction.profile before choosing.");
    emitResult({ choices, clips, image, identical });
    log([image, ...clips].map(rel).join("\n"));
    return 0;
  },
};
