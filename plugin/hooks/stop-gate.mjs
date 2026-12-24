#!/usr/bin/env node
// Stop: don't finish while a project you changed (uncommitted, or committed in this
// session) hasn't passed the full gate (`npx ct check <slug>`). Respects
// stop_hook_active (no loops). It fails open, but says so.
import { findCt, layout, readInput, runCt, sessionBase } from "./lib.mjs";

const input = await readInput();
if (input.stop_hook_active) process.exit(0);
const where = layout();
const ct = where && findCt(where.root);
if (!where || !ct) process.exit(0);

const base = sessionBase(input.session_id, where.root);
const r = runCt(ct, ["gate-status", "--json", ...(base ? [`--since=${base.commit}`, `--after=${base.time}`] : [])], where.root, 60_000);
// gate-status exits 1 when a project fails, so only unreadable output means it did not run.
let states;
try {
  states = JSON.parse((r.stdout ?? "").trim().split("\n").pop());
  if (!Array.isArray(states)) throw new Error("not a list");
} catch {
  const why = (r.stderr ?? "").trim().split("\n").pop();
  process.stdout.write(
    JSON.stringify({ systemMessage: `Continuity: the stop gate could not run, so nothing was verified. Run npx ct check <project>.${why ? `\n${why}` : ""}` }),
  );
  process.exit(0);
}
const failing = states.filter((s) => !s.passing);
if (!failing.length) process.exit(0);
const lines = failing.map((s) => `- ${s.slug}: ${s.reason} → run \`npx ct check ${s.slug}\` and fix every error (then look: \`npx ct sheet ${s.slug}\`).`);
process.stdout.write(
  JSON.stringify({
    decision: "block",
    reason: `Continuity definition of done not met:\n${lines.join("\n")}\nIf you are intentionally stopping mid-work, say so to the user and stop again.`,
  }),
);
process.exit(0);
