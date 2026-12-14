import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildProject } from "../../build/build.js";
import { digest, editorialHash, validReview } from "../lib/review.js";
import { stateDir, rel, WORK_ROOT, projectDir } from "../../paths.js";
import { directionSchema } from "../../themes/direction.js";
import { countBySeverity } from "../../spec/findings.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { log, ok } from "../lib/log.js";
import { iterationDir, readFindings, readState } from "../lib/store.js";
import { fmtTime } from "../lib/times.js";
import { emitResult } from "../lib/result.js";
import { productProof } from "../lib/proof.js";
import { AXES } from "./iterate.js";

export const reportCmd: Command = {
  name: "report",
  summary: "Write .continuity/report.md (+ poster.png, sheet.png) summarising the project, current iteration, scores and known issues.",
  usage: "ct report <project>",
  async run(a) {
    const slug = requireSlug(a);
    const b = await buildProject(slug, { write: false });
    const s = readState(slug);
    const last = s.iterations[s.iterations.length - 1];
    if (!b.ok || !last || last.hash !== b.hash) throw new Error("No current build evidence. Run ct check before reporting.");
    const it = last;
    const artifact = it.render && resolve(WORK_ROOT, it.render.file);
    if (artifact && (!existsSync(artifact) || (it.render?.digest && digest(artifact) !== it.render.digest))) {
      throw new Error("The recorded render is missing or changed. Re-render before reporting.");
    }
    const lines: string[] = [];
    const sb = b.storyboard;
    lines.push(`# ${sb?.title ?? slug}`, "");
    if (sb?.logline) lines.push(`> ${sb.logline}`, "");
    const treatment = join(projectDir(slug), "direction.json");
    if (existsSync(treatment)) {
      const d = directionSchema.parse(JSON.parse(readFileSync(treatment, "utf8")));
      lines.push(`**Direction** · ${d.profile} · ${d.reason}`, "", `${d.hook} → ${d.action} → ${d.payoff}`, "");
      if (d.studio) lines.push(`Studio · ${b.theme?.name} · ${b.typeKit?.roles.display.family.family} · ${sb?.register}`, "");
      for (const c of d.claims) lines.push(`- ${c.kind} · ${c.text}${c.source ? " · " + c.source : ""}`);
      lines.push("");
    }
    const proof = productProof(b);
    if (proof.sha256 || proof.issues.length) {
      lines.push("## Product evidence", "");
      if (proof.sha256) lines.push(proof.origin ?? "Unresolved source", "", "SHA-256 `" + proof.sha256 + "`", "");
      for (const f of proof.issues) lines.push("- **Blocked** " + f.rule + " · " + f.message);
      for (const item of proof.inventory) lines.push("- " + [item.element, item.kind ?? "unmapped", item.text, item.source].filter(Boolean).join(" · "));
      lines.push("");
    }
    if (b.timeline && sb) {
      lines.push(`**Format:** ${sb.format.aspect} · ${b.timeline.width}×${b.timeline.height} · ${b.timeline.fps}fps · ${b.timeline.duration}s · theme \`${sb.theme}\``, "");
      lines.push("| # | Scene | In | Duration | Intent | Transition out |", "|---|---|---|---|---|---|");
      sb.scenes.forEach((sc, i) => {
        const t = b.timeline!.scenes[i];
        lines.push(`| ${i + 1} | \`${sc.id}\` | ${fmtTime(t.start)} | ${sc.duration}s | ${sc.intent} | ${sc.transition?.type ?? "cut"} |`);
      });
      lines.push("");
    }
    if (it) {
      const dir = iterationDir(slug, it.n);
      lines.push(`## Iteration #${it.n}${s.best === it.n ? " (best)" : ""}`, "");
      lines.push(`- Sources: \`${it.hash}\``);
      if (s.best && s.best !== it.n) lines.push(`- Earlier best: #${s.best} (excluded from this report)`);
      if (it.review) lines.push(`- Playback: ${it.review.playback} (${it.review.editorial !== editorialHash(slug) ? "brief changed" : it.review.digest !== it.render?.digest ? "earlier encode" : "current encode"})`);
      const evidence = validReview(slug, dir, it.hash);
      if (evidence && evidence.digest === it.render?.digest) {
        lines.push(evidence.audio.present ? `- Audio · ${evidence.audio.lufs} LUFS · ${evidence.audio.truePeakDb} dBTP` : "- Audio · silent");
        const criticFile = join(dir, "critic.json");
        if (existsSync(criticFile)) {
          const critic = JSON.parse(readFileSync(criticFile, "utf8"));
          if (critic.hash === it.hash && critic.digest === evidence.digest && critic.editorial === evidence.editorial) {
            const mode = critic.creative ? "local measurements and model review" : "local measurements";
            lines.push(`- Independent critic · ${mode} · Technical issues ${critic.issues.length} · Shots ${critic.shots.length}`);
          }
        }
      }
      if (!proof.issues.length && it.release && evidence && it.release.digest === evidence.digest && it.release.editorial === editorialHash(slug)) lines.push(`- Released: ${it.release.at} · ${it.release.justification ?? "no exceptions"}`);
      else lines.push("- Release pending");
      const checks = readFindings(dir, "findings.json");
      const coverage = checks.find(f => f.rule === "frame-coverage");
      if (coverage) lines.push("- " + coverage.message);
      if (it.gate?.deep) lines.push(checks.some(f => f.rule === "motion-assertions") ? "- Deep check · no applicable fade assertions" : "- Deep check requested");
      if (it.gate) lines.push(`- Gate: ${it.gate.ok ? "✅ pass" : "❌ fail"} — ${it.gate.errors} errors, ${it.gate.warnings} warnings`);
      if (it.scores) lines.push(`- Critique: ${AXES.map((k) => `${k} ${it.scores![k]}`).join(" · ")} (mean ${it.scores.mean})`);
      if (it.render) lines.push(`- Render: \`${it.render.file}\`${it.render.draft ? " (draft)" : ""}`);
      if (it.note) lines.push(`- Note: ${it.note}`);
      lines.push("");
      const findings = [...checks, ...readFindings(dir, "render-findings.json")].filter((f) => f.severity !== "info");
      const c = countBySeverity(findings);
      if (findings.length) {
        lines.push(`### Known issues (${c.errors} errors, ${c.warnings} warnings)`, "");
        for (const f of findings.slice(0, 20)) lines.push(`- **${f.rule}** ${f.element ?? f.scene ?? ""}${f.time !== undefined ? ` @${fmtTime(f.time)}` : ""} — ${f.message}`);
        lines.push("");
      }
      const stills = join(dir, "stills");
      if (existsSync(stills)) {
        const files = readdirSync(stills).filter((f) => f.endsWith(".png")).sort();
        if (files.length) copyFileSync(join(stills, files[0]), join(stateDir(slug), "poster.png"));
      }
      const sheets = existsSync(dir) ? readdirSync(dir).filter((f) => /^sheet(-1)?\.png$/.test(f)) : [];
      if (sheets.length) copyFileSync(join(dir, sheets[0]), join(stateDir(slug), "sheet.png"));
      if (sheets.length) lines.push("![contact sheet](sheet.png)", "");
      if (existsSync(join(dir, "critique.md"))) lines.push("### Critique", "", readFileSafe(join(dir, "critique.md")), "");
    }
    if (s.verdicts.length) {
      lines.push("## History", "");
      for (const v of s.verdicts) lines.push(`- #${v.a} vs #${v.b} → **#${v.winner}** — ${v.reason}`);
      lines.push("");
    }
    const out = join(stateDir(slug), "report.md");
    writeFileSync(out, lines.join("\n"));
    emitResult({ file: out, iteration: it?.n ?? null, markdown: lines.join("\n") });
    ok(`wrote ${rel(out)}`);
    log(lines.slice(0, 6).join("\n"));
    return 0;
  },
};

function readFileSafe(p: string): string {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return "";
  }
}
