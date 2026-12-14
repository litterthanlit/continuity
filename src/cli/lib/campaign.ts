import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import type { BuildResult } from "../../build/build.js";
import { campaignFrame, type campaignPlans } from "../../spec/campaign.js";
import type { Finding } from "../../spec/findings.js";
import { PROJECTS_DIR } from "../../paths.js";

type Plan = ReturnType<typeof campaignPlans>[number];

// Include editorial files in the fingerprint. Never adopt or overwrite an
// edited derivative. A newly authored cut gets a distinct project and evidence.
export function fingerprint(root: string) {
  const hash = createHash("sha256");
  function visit(path: string, key: string) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) {
        if (!key && name === ".continuity") continue;
        visit(join(path, name), key + "/" + name);
      }
    } else if (stat.isFile()) {
      hash.update(JSON.stringify([key, stat.size])).update(readFileSync(path));
    } else throw new Error("Campaign input must be a regular file or directory: " + key);
  }
  visit(root, "");
  return hash.digest("hex");
}

export function prepareVariant(master: string, plan: Plan, projects = PROJECTS_DIR) {
  const root = join(projects, master);
  if (!lstatSync(root).isDirectory()) throw new Error("Expected a project directory");
  const stage = mkdtempSync(join(projects, ".ct-campaign-"));
  function copy(src: string, dest: string) {
    const stat = lstatSync(src);
    if (stat.isDirectory()) {
      mkdirSync(dest);
      for (const name of readdirSync(src)) copy(join(src, name), join(dest, name));
    } else if (stat.isFile()) copyFileSync(src, dest);
    else throw new Error("Unsupported campaign input: " + src);
  }
  try {
    for (const file of ["brief.md", "treatment.md", "direction.json", "theme.ts", "assets", "lib", "scenes"]) {
      const path = join(root, file);
      if (existsSync(path)) copy(path, join(stage, file));
    }
    writeFileSync(join(stage, "storyboard.json"), JSON.stringify(plan.storyboard, null, 2) + "\n");
    const hash = fingerprint(stage);
    const slug = `${master}-campaign-${plan.seconds}s-${plan.aspect.replace(":", "x")}-${hash.slice(0,12)}`;
    const dest = join(projects, slug);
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
    const failures = await page.evaluate(({ time, point, safe }) => {
      (window as unknown as { __ct: { seek(t: number): void } }).__ct.seek(time);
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
