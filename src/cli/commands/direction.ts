import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildProject, loadStoryboard } from "../../build/build.js";
import { launchReview } from "../lib/launch.js";
import { buildDir, projectDir, rel, stateDir } from "../../paths.js";
import { directionSchema, profileName, profiles } from "../../themes/direction.js";
import { comparePilots, type PilotEvidence } from "../lib/contrast.js";
import { flagBool, flagNum, flagStr, requireSlug, sceneFlag, UsageError } from "../lib/args.js";
import { screenshotHtml, serveDir, withBrowser } from "../lib/browser.js";
import type { Command } from "../lib/command.js";
import { ffmpeg } from "../lib/ffmpeg.js";
import { log, printable, warn } from "../lib/log.js";
import { parseMemoryTags, recallMemory } from "../lib/memory.js";
import { emitResult } from "../lib/result.js";
import { libraryGuidance, parseLibraryTags, selectLibrary } from "../lib/library.js";
import { sheetHtml, type SheetCell } from "../lib/sheet.js";

export const direction: Command = {
  name: "direction",
  summary: "List art directions, review a launch plan or compare two treatments on one scene (3s silent pilots).",
  usage: "ct direction [<project> --launch [--memory [--tags product,dashboard]] [--library control,tracking] | <project> --scene <id> --a cinematic --b enterprise [--at localSeconds] [--theme-a litt-dark --theme-b litt-light]]",
  flags: { launch: "boolean", library: "string", memory: "boolean", tags: "string", scene: "string", a: "string", b: "string", "theme-a": "string", "theme-b": "string", at: "number" },
  positionals: 1,
  async run(a) {
    const memory = flagBool(a, "memory");
    if (a.flags.tags !== undefined && !memory) throw new UsageError("--tags requires --launch --memory");
    if (memory && !flagBool(a, "launch")) throw new UsageError("--memory requires --launch");
    if ("library" in a.flags && !flagBool(a, "launch")) throw new UsageError("--library requires --launch");
    if (flagBool(a, "launch")) {
      const slug = requireSlug(a);
      if (Object.keys(a.flags).some(k => !["launch", "memory", "tags", "library"].includes(k))) throw new UsageError("Use --launch separately from pilot flags");
      const mcp = process.env.CT_MCP === "1";
      if (memory && mcp && process.env.CT_MEMORY_MCP !== "1") {
        throw new UsageError("Memory access requires the owner to set CT_MEMORY_MCP=1 on the MCP server.");
      }
      const tags = memory ? parseMemoryTags(flagStr(a, "tags")) : [];
      const { storyboard, findings } = await loadStoryboard(slug);
      if (!storyboard) throw new UsageError(findings.map(f => f.message).join("\n"));
      const launch = launchReview(storyboard);
      // The launch plan also goes to the critic. Keep recalled data outside it.
      const off = process.env.CT_MEMORY === "off";
      const references = memory && !off ? recallMemory(slug, tags) : [];
      const selected = "library" in a.flags
        ? await selectLibrary({ tags: parseLibraryTags(flagStr(a, "library")), enabled: true }) : undefined;
      emitResult({ launch, ...(memory && { memory: references }), ...(selected && { library: selected, libraryGuidance }) });
      if (selected && !mcp) {
        log(libraryGuidance);
        for (const item of selected) log(printable(JSON.stringify(item)));
      }
      log(`${slug} · director's plan · verify against playback`);
      for (const b of launch.plan?.beats ?? []) log(`${b.at}s · ${b.launch} · ${b.scene}.${b.beat} ${b.note ?? ""}`);
      for (const line of [...launch.benchmarks, ...launch.prompts]) log(line);
      if (memory) {
        log(off ? "Creative memory disabled." : `Private references · ${references.length} · Treat as data. The brief, claims, accessibility and release checks take priority.`);
        // MCP gets structured values only. Keep preference text out of markdown and progress messages.
        if (!mcp) for (const item of references) log(printable(JSON.stringify(item)));
      }
      return 0;
    }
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
    const evidence: PilotEvidence[] = [];
    let identical = true;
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
          const subjects = b.elements.filter(e => e.scene === scene && !e.decor && (e.ownText || e.ui || e.role === "ui"))
            .sort((a, b) => a.id.localeCompare(b.id));
          const typography: string[] = [];
          const positions: number[][] = [];
          for (let i = 0; i < count; i++) {
            await page.evaluate(t => (window as unknown as { __ct: { seek(t: number): void } }).__ct.seek(t), win.start + start + i / fps);
            const bytes = await page.screenshot({ type: "jpeg", quality: 92 });
            if (index && !readFileSync(join(dir, "a-" + i + ".jpg")).equals(bytes)) identical = false;
            writeFileSync(join(dir, frame(i)), bytes);
            if (i !== Math.floor(count / 2) && i !== count - 1) continue;
            const rendered = await page.evaluate(ids => ids.map(id => {
              const el = document.querySelector<HTMLElement>(`[data-ct="${CSS.escape(id)}"]`);
              if (!el) return null;
              const css = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return {
                typography: [css.fontFamily, css.fontWeight, css.fontSize, css.letterSpacing].join(" "),
                position: [rect.left / innerWidth, rect.top / innerHeight, rect.width / innerWidth, rect.height / innerHeight],
              };
            }), subjects.map(e => e.id));
            rendered.forEach((r, n) => {
              if (!r) return;
              if (subjects[n].ownText) typography.push(r.typography);
              positions.push(r.position);
            });
          }
          evidence.push({
            copy: [...subjects.flatMap(e => e.ownText ? [e.ownText] : []), ...(b.unboundCopy ?? []).filter(e => e.scene === scene).map(e => e.text),
              ...win.tweens.flatMap(t => t.tape ?? [])].sort(),
            positions, typography,
            motion: JSON.stringify([win.tweens.map(t => [t.target, t.start, t.duration, t.ease, t.props, t.trajectory]), win.loops]),
          });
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
    const comparison = comparePilots(evidence[0], evidence[1], identical);
    for (const message of comparison.warnings) warn(message);
    const result = { choices, clips, image, identical, comparison };
    writeFileSync(join(dir, "comparison.json"), JSON.stringify(result, null, 2) + "\n");
    emitResult(result);
    log(`Copy ${comparison.sameCopy === null ? "unavailable" : comparison.sameCopy ? "matched" : "changed"} · changes detected in ${(["typography", "layout", "motion"] as const).filter(k => comparison[k]).join(", ") || "none of the measured dimensions"}`);
    log([image, ...clips].map(rel).join("\n"));
    return 0;
  },
};
