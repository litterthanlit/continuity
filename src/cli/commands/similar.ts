import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildProject, type BuildResult } from "../../build/build.js";
import { projectDir, PROJECTS_DIR } from "../../paths.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { color, fail, log } from "../lib/log.js";
import { report } from "../lib/project.js";
import { emitResult } from "../lib/result.js";
import { describe, fingerprint, likeness, shared, type Likeness } from "../lib/similar.js";

const isFilm = (slug: string) => existsSync(join(projectDir(slug), "storyboard.json"));
/** A trial or a campaign cut made from `master`. */
const derived = (name: string, master: string) => name.startsWith(`${master}-trial-`) || name.startsWith(`${master}-campaign-`);

/** Every other film worth comparing with: not a gallery, a bench run or a copy of this one (or its master). */
function pool(slug: string): string[] {
  return readdirSync(PROJECTS_DIR)
    .filter((s) => s !== slug && !s.startsWith("_") && !s.startsWith(".") && isFilm(s))
    .filter((s) => (!s.startsWith("bench-") || slug.startsWith("bench-")) && !derived(s, slug) && !derived(slug, s))
    .sort();
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const round = (l: Likeness): Likeness => ({
  overall: r2(l.overall),
  opening: r2(l.opening),
  structure: r2(l.structure),
  joins: r2(l.joins),
  moves: r2(l.moves),
  framing: l.framing === null ? null : r2(l.framing),
});

async function build(slug: string): Promise<BuildResult | undefined> {
  try {
    const b = await buildProject(slug, { write: false });
    return b.ok ? b : undefined;
  } catch {
    return undefined;
  }
}

export const similar: Command = {
  name: "similar",
  summary: "How alike a film's structure is to earlier ones (opening, pacing, joins, moves, framing). Advice only.",
  usage: "ct similar <project> [--against a,b] [--top 3]",
  flags: { against: "string", top: "number" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const top = flagNum(a, "top") ?? 3;
    if (!Number.isInteger(top) || top < 1) throw new UsageError("--top takes a whole number from 1");
    const against = flagStr(a, "against")
      ?.split(",")
      .map((s) => requireSlug({ _: [s.trim()], flags: {} }));
    const unknown = against?.filter((s) => !isFilm(s));
    if (unknown?.length) throw new UsageError(`--against: no project "${unknown.join('", "')}" with a storyboard.json`);

    const own = await buildProject(slug, { write: false });
    if (!own.ok) {
      report("build", own.findings);
      fail(`${slug} does not build`);
      return 1;
    }
    const mine = fingerprint(own);

    const compared: string[] = [];
    const skipped: string[] = [];
    const all: Array<{ slug: string; l: Likeness }> = [];
    for (const other of against ?? pool(slug)) {
      const b = await build(other);
      if (!b) {
        skipped.push(other);
        continue;
      }
      compared.push(other);
      all.push({ slug: other, l: likeness(mine, fingerprint(b)) });
    }
    const matches = all.sort((x, y) => y.l.overall - x.l.overall || x.slug.localeCompare(y.slug)).slice(0, top);
    emitResult({ slug, compared, skipped, matches: matches.map((m) => ({ slug: m.slug, ...round(m.l), says: describe(m.slug, m.l) })) });

    if (skipped.length) log(color.yellow(`skipped (does not build): ${skipped.join(", ")}`));
    if (!matches.length) {
      log("nothing to compare with");
      return 0;
    }
    const width = Math.max(...matches.map((m) => m.slug.length));
    for (const m of matches) log(`${m.l.overall.toFixed(2)}  ${m.slug.padEnd(width)}   ${shared(m.l)}`);
    log(color.dim("Advice only: high likeness is not a fault, and a series may want it. These numbers are not yet calibrated against a person's eye."));
    return 0;
  },
};
