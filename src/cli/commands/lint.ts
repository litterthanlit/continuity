import { loadStoryboard } from "../../build/build.js";
import { lintStoryboard } from "../../lint/timeline.js";
import { sceneTimings } from "../../spec/storyboard.js";
import { flagBool, requireSlug, sceneFlag } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { buildAndLint, buildSummary, report } from "../lib/project.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";

export const lint: Command = {
  name: "lint",
  summary: "Fast static gate: storyboard schema, build, timeline motion lint, HyperFrames lint. No browser.",
  usage:
    "ct lint <project> [--scene <id>] [--storyboard] [--fast] [--json]\n" +
    "  --scene       lint one scene in isolation (parallel builders)\n" +
    "  --storyboard  validate storyboard.json only (before any scene exists) and print timings\n" +
    "  --fast        skip HyperFrames lint and write no build (used by the edit hook)",
  flags: { scene: "string", storyboard: "boolean", fast: "boolean", json: "boolean" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const json = flagBool(a, "json");
    if (flagBool(a, "storyboard")) {
      const { storyboard, findings } = await loadStoryboard(slug);
      if (storyboard) findings.push(...lintStoryboard(storyboard));
      if (storyboard) {
        const t = sceneTimings(storyboard);
        emitResult({ duration: t.duration, scenes: t.scenes.map((s, i) => ({ id: s.id, start: s.start, duration: storyboard.scenes[i].duration })) });
      }
      if (storyboard && !json) {
        const t = sceneTimings(storyboard);
        log(`${storyboard.title} — ${storyboard.format.aspect} · ${t.duration}s · ${t.scenes.length} scenes`);
        t.scenes.forEach((s, i) => log(`  ${s.id.padEnd(16)} ${s.start.toFixed(2).padStart(6)}s +${storyboard.scenes[i].duration}s  ${storyboard.scenes[i].transition?.type ?? "cut"}`));
      }
      return report("storyboard", findings, { json }) ? 0 : 1;
    }
    const fast = flagBool(a, "fast");
    const { build, findings } = await buildAndLint(slug, { hf: !fast, write: !fast, scene: sceneFlag(a) });
    if (!json) log(buildSummary(build));
    emitResult({ summary: buildSummary(build) });
    return report("lint", findings, { json }) ? 0 : 1;
  },
};
