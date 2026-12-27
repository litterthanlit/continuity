import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type { Page } from "puppeteer-core";
import type { BuildResult } from "../../build/build.js";
import { campaignFrame, campaignPlans, campaignSchema } from "../../spec/campaign.js";
import type { Finding } from "../../spec/findings.js";
import { loadMusic, type Music } from "../../audio/music.js";
import { projectDir, PROJECTS_DIR } from "../../paths.js";
import { cueSheet } from "../commands/mix.js";

type Plan = ReturnType<typeof campaignPlans>[number];
export async function loadCampaign(slug: string, dir = projectDir(slug)) {
  const read = (file:string) => JSON.parse(readFileSync(join(dir,file),"utf8"));
  const manifest = campaignSchema.parse(read("campaign.json"));
  const music = new Map<number,Music>();
  for (const cut of manifest.cuts) {
    if (cut.music && existsSync(join(dir,cut.music.src))) {
      assertRegularUnder(dir, posix.normalize(cut.music.src));
      music.set(cut.seconds,await loadMusic(dir,cut.music));
    }
  }
  const grids = new Map([...music].map(([seconds,m])=>[seconds,m.grid]));
  return campaignPlans(read("storyboard.json"),manifest,grids).map(p=>({...p,music:music.get(p.seconds)}));
}

const AUDIO_ASSET = /\.(wav|mp3|m4a|aac|ogg|flac|vtt)$/i;

function assertRegularUnder(root: string, relPath: string): string {
  const parts = relPath.split("/").filter(Boolean);
  let cur = root;
  for (let i = 0; i < parts.length; i++) {
    cur = join(cur, parts[i]);
    if (!existsSync(cur)) throw new Error("Missing campaign sound input: " + relPath);
    const stat = lstatSync(cur);
    if (i < parts.length - 1) {
      if (!stat.isDirectory()) throw new Error("Unsupported campaign input: " + cur);
    } else if (!stat.isFile()) {
      throw new Error("Unsupported campaign input: " + cur);
    }
  }
  return cur;
}

// Include editorial files in the fingerprint. Never adopt or overwrite an
// edited derivative. A newly authored cut gets a distinct project and evidence.
export function fingerprint(root: string) {
  const hash = createHash("sha256");
  function visit(path: string, key: string) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) {
        if (!key && (name === ".continuity" || name === "board")) continue;
        visit(join(path, name), key + "/" + name);
      }
    } else if (stat.isFile()) {
      hash.update(JSON.stringify([key, stat.size])).update(readFileSync(path));
    } else throw new Error("Campaign input must be a regular file or directory: " + key);
  }
  visit(root, "");
  return hash.digest("hex");
}

export function prepareVariant(master: string, plan: Plan, projects = PROJECTS_DIR, expectedSlug?: string) {
  const root = join(projects, master);
  if (!lstatSync(root).isDirectory()) throw new Error("Expected a project directory");
  const stage = mkdtempSync(join(projects, ".ct-campaign-"));

  try {
    // Collect audio files owned by this cut so unrelated cuts (or master mix) never
    // enter this variant's fingerprint or invalidate unaffected review evidence.
    const usedAudio = new Set<string>();
    const norm = (p: string) => posix.normalize(p.replaceAll("\\", "/"));
    if (plan.storyboard.music?.src) {
      const src = norm(plan.storyboard.music.src);
      assertRegularUnder(root, src);
      usedAudio.add(src);
      const siblingVtt = src.replace(/\.[^.]+$/, ".vtt");
      if (siblingVtt !== src && existsSync(join(root, siblingVtt))) {
        assertRegularUnder(root, siblingVtt);
        usedAudio.add(siblingVtt);
      }
    }
    let soundFile: string | undefined;
    if (plan.sound) {
      soundFile = assertRegularUnder(root, norm(plan.sound));
      const parsed = cueSheet.parse(JSON.parse(readFileSync(soundFile, "utf8")));
      for (const cue of parsed.cues) {
        const src = norm(cue.src);
        assertRegularUnder(root, src);
        usedAudio.add(src);
      }
    }

    function copy(src: string, dest: string) {
      const stat = lstatSync(src);
      if (stat.isDirectory()) {
        mkdirSync(dest);
        for (const name of readdirSync(src)) copy(join(src, name), join(dest, name));
      } else if (stat.isFile()) copyFileSync(src, dest);
      else throw new Error("Unsupported campaign input: " + src);
    }

    function copyAssets(src: string, dest: string, relPrefix: string) {
      const stat = lstatSync(src);
      if (stat.isDirectory()) {
        for (const name of readdirSync(src)) {
          copyAssets(join(src, name), join(dest, name), relPrefix + "/" + name);
        }
      } else if (stat.isFile()) {
        if (AUDIO_ASSET.test(src) && !usedAudio.has(relPrefix)) return;
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(src, dest);
      } else throw new Error("Unsupported campaign input: " + src);
    }

    for (const file of ["brief.md", "treatment.md", "direction.json", "theme.ts", "lib", "scenes"]) {
      const path = join(root, file);
      if (existsSync(path)) copy(path, join(stage, file));
    }
    const assetsPath = join(root, "assets");
    if (existsSync(assetsPath)) copyAssets(assetsPath, join(stage, "assets"), "assets");
    // Copy any non-assets audio path explicitly referenced by this cut's music.src.
    for (const relPath of usedAudio) {
      if (!relPath.startsWith("assets/")) {
        const dest = join(stage, relPath);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(assertRegularUnder(root, relPath), dest);
      }
    }
    if (soundFile) copyFileSync(soundFile, join(stage, "sound.json"));
    writeFileSync(join(stage, "storyboard.json"), JSON.stringify(plan.storyboard, null, 2) + "\n");
    const hash = fingerprint(stage);
    const slug = `${master}-campaign-${plan.seconds}s-${plan.aspect.replace(":", "x")}-${hash.slice(0,12)}`;
    const dest = join(projects, slug);
    // Board-linked revisions may check an existing cut but must never regenerate it.
    if (expectedSlug !== undefined && (expectedSlug !== slug || !existsSync(dest)))
      throw new Error("The reviewed cut no longer matches the master campaign.");
    if (existsSync(dest)) {
      if (fingerprint(dest) !== hash) throw new Error(`Existing variant ${slug} was edited. Preserving it. Move it before regenerating.`);
    } else renameSync(stage, dest);
    return slug;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export async function inspectCampaign(page: Page, build: BuildResult, only?: string, capture?: (time: number) => Promise<void>) {
  const format = build.storyboard?.format;
  const findings: Finding[] = [];
  if (!format?.campaign || !build.timeline) return findings;
  const safe = campaignFrame(format.aspect);
  for (const point of format.campaign.reviews) {
    if (only && only !== point.scene) continue;
    const time = build.timeline.scenes.find(s => s.scene === point.scene)!.start + point.at;
    const failures = await page.evaluate(async ({ time, point, safe }) => {
      await window.__ct!.seek(time);
      const failures = [];
      for (const name of point.elements) {
        const id = point.scene + "." + name;
        const el = document.querySelector<HTMLElement>(`[data-ct="${CSS.escape(id)}"]`);
        if (!el) { failures.push({ id, reason: "missing" }); continue; }
        const rect = el.getBoundingClientRect();
        let opacity = 1;
        for (let p: HTMLElement | null = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
        const reason = !rect.width || !rect.height || opacity < .9 || getComputedStyle(el).visibility !== "visible" ? "hidden" :
          rect.left < safe.left - 1 || rect.top < safe.top - 1 || rect.right > safe.right + 1 || rect.bottom > safe.bottom + 1 ? "outside safe area" :
          el.innerText?.trim() && parseFloat(getComputedStyle(el).fontSize) * rect.height / (el.offsetHeight || rect.height) * 390 / innerWidth < 12 ? "below 12px at phone width" : "";
        if (reason) failures.push({ id, reason });
      }
      return failures;
    }, { time, point, safe });
    for (const f of failures) findings.push({ source: "probe", rule: "campaign-safe", severity: "error", element: f.id,
      scene: point.scene, time, message: `${f.id} is ${f.reason} at the scheduled review` });
    await capture?.(time);
  }
  return findings;
}
