import { validReview } from "../lib/review.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { buffer } from "node:stream/consumers";
import { buildProject } from "../../build/build.js";
import { sourceHash } from "../../build/hash.js";
import { BUILD_DIR, rel } from "../../paths.js";
import { flagBool, flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { screenshotHtml, withBrowser } from "../lib/browser.js";
import type { Command } from "../lib/command.js";
import { appendDecision, picksOf, readDecisions, winnerOf } from "../lib/decisions.js";
import { captureFrames } from "../lib/frames.js";
import { fail, log, ok, step, warn } from "../lib/log.js";
import { report } from "../lib/project.js";
import { emitResult } from "../lib/result.js";
import { addReview, critiqueGaps, reviewsDir } from "../lib/reviews.js";
import { defaultCols, sheetHtml, type SheetCell } from "../lib/sheet.js";
import { iterationDir, iterationForHash, readState, restoreIteration, updateState } from "../lib/store.js";
import { readWords } from "../lib/words.js";
import { launchCritique, launchReady, launchSnapshot } from "../lib/launch.js";

export const AXES = ["intent", "composition", "typography", "temporal", "craft"] as const;

export const score: Command = {
  name: "score",
  summary: "Record critique scores (1–5 per axis) and an optional critique as a new review of a checked iteration.",
  usage: "ct score <project> --intent N --composition N --typography N --temporal N --craft N [--iteration N] [--playback sampled|muted|full] [--note \"…\"] [--file critique.md|- | --critique \"markdown\"]",
  flags: { intent: "number", composition: "number", typography: "number", temporal: "number", craft: "number", iteration: "number", playback: "string", note: "string", file: "string", critique: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const scores: Record<string, number> = {};
    for (const ax of AXES) {
      const v = flagNum(a, ax);
      if (v === undefined) throw new UsageError(`missing --${ax}`);
      if (v < 1 || v > 5) throw new UsageError(`--${ax} must be 1–5`);
      scores[ax] = v;
    }
    const playback = a.flags.playback;
    if (playback !== undefined && playback !== "sampled" && playback !== "muted" && playback !== "full") throw new UsageError("Invalid playback mode");
    // Everything that can be refused is refused before anything is saved.
    const critique = await critiqueInput(flagStr(a, "file"), flagStr(a, "critique"));
    const it = reviewedIteration(slug, flagNum(a, "iteration"));
    const evidence = validReview(slug, iterationDir(slug, it.n), it.hash);
    if (playback && (!evidence || evidence.digest !== it.render?.digest)) throw new UsageError("Run ct review on this cut and brief before recording playback");
    const mean = Math.round((AXES.reduce((s, k) => s + scores[k], 0) / AXES.length) * 10) / 10;
    const launch = launchSnapshot(iterationDir(slug, it.n)) ? launchCritique(critique) : undefined;
    const pass = AXES.every((k) => scores[k] >= 4) && (!launch || (launch.ready && !!playback));
    const note = flagStr(a, "note");
    const cut = evidence && { digest: evidence.digest, editorial: evidence.editorial, draft: evidence.video === "render-draft.mp4" };
    const saved = updateState(slug, (st) => {
      const rec = st.iterations.find((i) => i.n === it.n)!;
      const record = addReview(slug, it.n, { at: new Date().toISOString(), iteration: it.n, hash: rec.hash, scores: { ...scores, mean }, playback, note, cut, launch: launch ? true : undefined }, critique);
      rec.review = cut && playback ? { playback, digest: cut.digest, editorial: cut.editorial } : undefined;
      rec.release = undefined;
      rec.scores = { ...scores, mean };
      rec.note = note ?? rec.note;
      if (st.best === it.n && !pass) delete st.best;
      const promoted = pass && st.best === undefined && !!rec.gate?.ok;
      if (promoted) st.best = it.n;
      return { record, promoted, best: st.best ?? null, last: st.iterations.at(-1)!.n };
    });
    const critiqueFile = saved.record.critique && join(reviewsDir(slug, it.n), saved.record.critique);
    ok(`iteration ${it.n}, review ${saved.record.id}: ${AXES.map((k) => `${k} ${scores[k]}`).join(" · ")} (mean ${mean})`);
    if (saved.promoted) ok(`iteration ${it.n} is the first scored iteration with a clean gate — marked best`);
    const gaps = launch?.gaps ?? critiqueGaps(critique);
    if (gaps.length) warn(`critique is incomplete: ${gaps.join(", ")}`);
    emitResult({ iteration: it.n, review: saved.record.id, critique: critiqueFile, critiqueGaps: gaps, recommendation: launch?.recommendation, scores: { ...scores, mean }, passesBar: pass, best: saved.best });
    const next = saved.last === it.n ? "Run ct release to verify delivery readiness." : `ct release signs off only the latest iteration (#${saved.last}), not this one.`;
    if (launch && !playback) warn("Launch held. Run ct review and score the encode with --playback.");
    else if (launch && !launch.ready) warn("Launch review · " + (launch.recommendation ?? "incomplete") + " · hold for creative review.");
    else log(pass ? `Creative scores pass. ${next}` : "below the bar (every axis must be ≥ 4) — fix the top issues and iterate.");
    return 0;
  },
};

/** The critique's text from `--file` (`-` is stdin) or `--critique`; undefined when there is none. */
async function critiqueInput(file: string | undefined, text: string | undefined): Promise<string | undefined> {
  if (file === undefined) {
    if (text === undefined) return;
    if (!text.trim()) throw new UsageError("--critique is blank");
    return text.endsWith("\n") ? text : text + "\n";
  }
  if (text !== undefined) throw new UsageError("give --file or --critique, not both");
  if (file === "-" && process.stdin.isTTY) throw new UsageError("--file - reads the critique from a pipe or heredoc, and stdin is a terminal");
  let read: string;
  try {
    // The stream, not readFileSync(0): something loaded at startup touches process.stdin, which makes a
    // pipe non-blocking, and a synchronous read of one still being written fails with EAGAIN.
    read = file === "-" ? (await buffer(process.stdin)).toString("utf8") : readFileSync(file, "utf8");
  } catch (e) {
    throw new UsageError(`cannot read --file ${file}: ${(e as Error).message}`);
  }
  if (!read.trim()) throw new UsageError(`--file ${file} is blank`);
  return read;
}

/** The iteration a score is about: the one named, or the newest recorded for the current sources. Never a new one. */
function reviewedIteration(slug: string, n: number | undefined) {
  const state = readState(slug);
  const last = state.iterations.at(-1);
  if (!last) throw new UsageError("nothing has been checked yet. Run ct check first");
  const it = n === undefined ? iterationForHash(state, sourceHash(slug).combined) : state.iterations.find((i) => i.n === n);
  if (it) return it;
  if (n !== undefined) throw new UsageError(`iteration ${n} not found (see ct status)`);
  throw new UsageError(`the sources changed since iteration ${last.n} was recorded, so no reviewed cut matches them. Run ct check and ct review, or score that cut with --iteration ${last.n}`);
}

export const verdict: Command = {
  name: "verdict",
  summary: "Record a pairwise decision between two iterations (a winner, a tie, neither or later) and who made it; promotes a winner to best when it earns it.",
  usage: "ct verdict <project> <a> <b> --winner <n|tie|neither|later> [--by owner|agent] (--reason \"…\" | --reason-file <path|-> | --no-reason)",
  flags: { winner: "string", by: "string", reason: "string", "reason-file": "string", "no-reason": "boolean" },
  positionals: 3,
  async run(a) {
    const slug = requireSlug(a);
    const [na, nb] = [Number(a._[1]), Number(a._[2])];
    if (!na || !nb || na === nb) throw new UsageError("give two different iteration numbers (see ct status)");
    const given = flagStr(a, "winner");
    const outcome = given === "tie" || given === "neither" || given === "later" ? given : Number(given) === na ? "a" : Number(given) === nb ? "b" : undefined;
    if (!outcome) throw new UsageError(`give --winner ${na}, ${nb}, tie, neither or later`);
    // An agent unless it says otherwise: its pick must never read as the owner's.
    const by = flagStr(a, "by") ?? "agent";
    if (by !== "owner" && by !== "agent") throw new UsageError(`--by is owner or agent, got "${by}"`);
    const typed = flagStr(a, "reason");
    const file = flagStr(a, "reason-file");
    const noReason = flagBool(a, "no-reason");
    if ([typed !== undefined, file !== undefined, noReason].filter(Boolean).length > 1) throw new UsageError("give only one of --reason, --reason-file and --no-reason");
    const reason = file === undefined ? typed : await readWords("reason-file", file);
    if (file !== undefined && !reason?.trim()) throw new UsageError(`--reason-file ${file} is blank`);
    if (!noReason && !reason?.trim()) throw new UsageError("say why with --reason, or --no-reason if none was given");
    const known = readState(slug).iterations;
    if (![na, nb].every((n) => known.some((i) => i.n === n))) throw new UsageError("unknown iteration");
    // Both under one lock. A crash between them keeps the decision and leaves best unmoved.
    const saved = updateState(slug, (s) => {
      const get = (n: number) => s.iterations.find((i) => i.n === n)!;
      const cutOf = (n: number) => ({ iteration: n, hash: get(n).hash, digest: get(n).render?.digest });
      const record = appendDecision(slug, { kind: "pick", by, options: [cutOf(na), cutOf(nb)], outcome, words: reason ?? null });
      const winner = winnerOf(record);
      log(`recorded: #${na} vs #${nb} → ${winner === null ? outcome : "#" + winner} (${by})`);
      if (winner !== null) {
        const w = get(winner);
        const best = s.best ? get(s.best) : undefined;
        if (!w.gate?.ok) warn(`#${winner} has no passing gate — not promoting to best`);
        else if (!AXES.every((k) => (w.scores?.[k] ?? 0) >= 4)) warn("Winner is below the creative bar");
        else if (launchSnapshot(iterationDir(slug, w.n)) && !launchReady(slug, w)) warn("Winner needs a current launch critique recommending presentation");
        else if (!best || (w.gate.errors <= (best.gate?.errors ?? Infinity) && s.best !== winner)) {
          s.best = winner;
          ok(`#${winner} is now the best iteration`);
        } else log(`best stays #${s.best}`);
      }
      return { id: record.id, outcome, winner, by, best: s.best ?? null, verdicts: picksOf(readDecisions(slug).decisions).length };
    });
    emitResult(saved);
    return 0;
  },
};

export const restore: Command = {
  name: "restore",
  summary: "Restore a previous iteration's sources (storyboard, scenes, theme, assets) into the project — e.g. back to the best.",
  usage: "ct restore <project> <n|best>",
  flags: {},
  positionals: 2,
  async run(a) {
    const slug = requireSlug(a);
    const s = readState(slug);
    const n = a._[1] === "best" ? s.best : Number(a._[1]);
    if (!n) throw new UsageError("which iteration? (number or 'best')");
    const { saved, unsaved } = restoreIteration(slug, n);
    emitResult({ restored: n, saved, unsaved });
    ok(`restored iteration ${n} sources into projects/${slug} (what was there is kept as iteration ${saved})`);
    if (unsaved.length) warn(`iteration ${n} was recorded before these were saved, so they were left as they are: ${unsaved.join(", ")}`);
    return 0;
  },
};

export const compare: Command = {
  name: "compare",
  summary: "Side-by-side pack of two iterations at matching points of each video, in both orders (A|B and B|A) for unbiased pairwise judging.",
  usage: "ct compare <project> <a> <b> [--frames 8]",
  flags: { frames: "number" },
  positionals: 3,
  async run(a) {
    const slug = requireSlug(a);
    const [na, nb] = [Number(a._[1]), Number(a._[2])];
    if (!na || !nb) throw new UsageError("give two iteration numbers (see ct status)");
    const nFrames = flagNum(a, "frames") ?? 8;
    const builds = [];
    for (const n of [na, nb]) {
      const src = join(iterationDir(slug, n), "src");
      if (!existsSync(src)) throw new UsageError(`iteration ${n} has no source snapshot`);
      const outDir = join(BUILD_DIR, `${slug}@${n}`);
      const b = await buildProject(slug, { srcDir: src, outDir });
      if (!b.ok || !b.timeline) {
        report("build", b.findings);
        fail(`iteration ${n} does not build`);
        return 1;
      }
      builds.push({ n, b, outDir });
    }
    const packDir = join(iterationDir(slug, nb), `compare-${na}-${nb}`);
    mkdirSync(packDir, { recursive: true });
    const frames: Record<number, Array<{ t: number; file: string }>> = {};
    for (const { n, b, outDir } of builds) {
      const d = b.timeline!.duration;
      const times = Array.from({ length: nFrames }, (_, i) => Math.round(((i + 0.5) / nFrames) * d * 1000) / 1000);
      step(`capturing ${nFrames} frames of #${n}`);
      frames[n] = await captureFrames(slug, times, join(packDir, `i${n}`), "t", outDir);
    }
    const tl = builds[1].b.timeline!;
    const aspect = tl.width / tl.height;
    const cols = Math.min(defaultCols(aspect), nFrames);
    const rowsFor = (first: number, second: number): SheetCell[] => {
      const cells: SheetCell[] = [];
      for (let i = 0; i < nFrames; i += cols) {
        for (const [label, n] of [["A", first], ["B", second]] as const) {
          for (const f of frames[n].slice(i, i + cols)) cells.push({ src: relative(packDir, f.file), time: f.t, label: `${label} = #${n}` });
        }
      }
      return cells;
    };
    const outs: string[] = [];
    await withBrowser(async (browser) => {
      for (const [first, second, name] of [[na, nb, "pack-ab.png"], [nb, na, "pack-ba.png"]] as const) {
        const html = sheetHtml({
          title: `${slug}: A = #${first}  vs  B = #${second}`,
          meta: "rows alternate A / B at the same relative points of each video",
          cells: rowsFor(first, second),
          cols,
          aspect,
        });
        const out = join(packDir, name);
        await screenshotHtml(html, out, { width: 1568, baseDir: packDir, browser });
        outs.push(out);
      }
    });
    const scoresOf = (n: number) => readState(slug).iterations.find((i) => i.n === n)?.scores;
    writeFileSync(
      join(packDir, "README.md"),
      `# Compare #${na} vs #${nb}\n\nJudge each axis (intent, composition, typography, temporal, craft) A vs B in pack-ab.png, then again in pack-ba.png.\nIf the two passes disagree, it's a tie — keep the incumbent.\n\nRecorded scores: #${na} ${JSON.stringify(scoresOf(na) ?? {})} · #${nb} ${JSON.stringify(scoresOf(nb) ?? {})}\n`,
    );
    emitResult({ a: na, b: nb, packs: outs, readme: join(packDir, "README.md"), scores: { [na]: scoresOf(na) ?? null, [nb]: scoresOf(nb) ?? null } });
    for (const o of outs) log(`  ${rel(o)}`);
    ok("read both packs, then: npx ct verdict " + `${slug} ${na} ${nb} --winner <n|tie|neither|later> (--reason "…" | --reason-file <path|-> | --no-reason)`);
    return 0;
  },
};
