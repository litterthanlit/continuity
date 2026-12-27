import { lstatSync, readFileSync } from "node:fs";
import { z } from "zod";
import { UsageError } from "../src/cli/lib/args.js";
import { confirmAction, quoted } from "../src/cli/lib/confirm-action.js";
import { judge, screeningStatus, type Dirs } from "./judge.js";

const exported = z.strictObject({
  comparison: z.string().regex(/^cmp-\d+$/),
  pass: z.union([z.literal(1), z.literal(2)]),
  answers: z.array(z.strictObject({
    pair: z.string().regex(/^p[1-9]\d*$/),
    choice: z.enum(["A", "B", "tie", "neither"]).nullable(),
    recall: z.string().max(20_000),
    note: z.string().max(20_000),
  })),
});

function inspect(dirs: Dirs, cmp: string, file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 4 * 1024 * 1024) throw new UsageError("Choose a screening JSON file up to 4 MiB");
  const bytes = readFileSync(file);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    // JSON.parse can quote private text in the error.
    throw new UsageError("Cannot read the screening JSON");
  }
  const parsed = exported.safeParse(raw);
  if (!parsed.success) throw new UsageError("Invalid screening export. Use the original file from Save my notes.");
  const { comparison, pass, answers } = parsed.data;
  if (comparison !== cmp) throw new UsageError("This export belongs to a different comparison");
  const status = screeningStatus(dirs, cmp, pass);
  const byId = new Map(answers.map(a => [a.pair, a]));
  if (byId.size !== answers.length || byId.size !== status.pairs.length || status.pairs.some(p => !byId.has(p.id)))
    throw new UsageError("Need exactly one answer per screened pair, including unanswered pairs");
  return { bytes, pass, byId, status };
}

/** Preview availability without exposing the viewer's decisions. Only an interactive operator can submit a single answer. */
export async function intake(dirs: Dirs, cmp: string, file: string, pair: string | undefined): Promise<void> {
  if (pair !== undefined && (process.env.CT_MCP === "1" || process.env.CT_RESULT_FILE || !process.stdin.isTTY || !process.stdout.isTTY))
    throw new UsageError("Recording a pick requires an interactive terminal. Omit --pair for a read-only preview.");
  const { bytes, pass, byId, status } = inspect(dirs, cmp, file);
  if (pair === undefined) {
    console.log(`${cmp} · pass ${pass} · preview only`);
    for (const p of status.pairs) {
      const state = p.recorded ? "already recorded" : byId.get(p.id)!.choice ? "ready" : "no choice";
      console.log(`${p.id} · ${state}`);
    }
    return;
  }
  const answer = byId.get(pair);
  if (!answer?.choice) throw new UsageError("Choose a screened pair with a pick");
  if (status.pairs.some(p => p.id === pair && p.recorded)) throw new Error("This pass already has a final pick for that pair");

  console.log(`${cmp} · pass ${pass} · ${pair} · ${answer.choice}`);
  console.log("Private recall", quoted(answer.recall));
  console.log("Private reason", quoted(answer.note));
  console.log("Confirm only a choice the viewer made. This records one benchmark vote. It grants no reuse or release approval.");
  if (!await confirmAction("record", "this final pick")) throw new Error("Cancelled. No pick recorded.");

  const current = inspect(dirs, cmp, file);
  if (!bytes.equals(current.bytes) || JSON.stringify(status) !== JSON.stringify(current.status))
    throw new Error("Screening changed during confirmation. No pick recorded.");
  judge(dirs, cmp, pair, pass, answer.choice, answer.note, answer.recall);
  console.log(`Recorded ${pair} · pass ${pass}. Notes stay private.`);
}
