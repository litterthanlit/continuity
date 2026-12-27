import { revisionSchema } from "../../spec/revision.js";
import { flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { confirmAction } from "../lib/confirm-action.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { checkProject, regularFile } from "../lib/revision-store.js";
import { verifyRevision } from "../lib/revision-verify.js";
import { createRevision, planFor, preparePin, prepareUnlock, revisionStatus, undoRevision } from "../lib/revisions.js";
import { readWords } from "../lib/words.js";

async function request(op: string, path: string) {
  if (path !== "-" && regularFile(path).size > 512 * 1024) throw new UsageError("Revision request is too large.");
  const text = await readWords(op, path);
  if (Buffer.byteLength(text) > 512 * 1024) throw new UsageError("Revision request is too large.");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new UsageError("Expected a JSON revision request."); }
  const parsed = revisionSchema.safeParse(value);
  if (!parsed.success) throw new UsageError(parsed.error.issues.slice(0, 5).map(i => i.path.join(".") + " · " + i.message).join("\n"));
  return parsed.data;
}

export const revise: Command = {
  name: "revise",
  summary: "Plan fixed-length edits, protect intervals and compare an isolated candidate with the reviewed original.",
  usage: [
    "ct revise <project> [--plan <request.json|-> | --create <request.json|->]",
    "ct revise <project> --pin <locks.json> [--board <approved-board-digest>]",
    "ct revise <project> --unlock <pin-id>",
    "ct revise <project> [--verify <candidate> | --undo <candidate>]",
  ].join("\n"),
  flags: { plan: "string", create: "string", pin: "string", board: "string", unlock: "string", verify: "string", undo: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const ops = Object.keys(a.flags).filter(k => k !== "board");
    const op = ops[0], value = flagStr(a, op), board = flagStr(a, "board");
    if (ops.length > 1 || (op && !value?.trim())) throw new UsageError("Choose one revision operation and give it a value.");
    if (board !== undefined && (op !== "pin" || !board)) throw new UsageError("--board requires --pin and an approved board digest.");
    if (process.env.CT_MCP === "1" && op && !(op === "plan" && value === "-"))
      throw new UsageError("MCP can inspect revision plans only.");
    const show = (data: Record<string, unknown>) => {
      emitResult(data);
      log(JSON.stringify(data, null, 2));
      return data.ok === false ? 1 : 0;
    };
    checkProject(slug);
    if (!value) return show(await revisionStatus(slug));
    if (op === "plan") return show((await planFor(slug, await request(op, value))).result);
    if (op === "create") return show(await createRevision(slug, await request(op, value)));
    if (op === "verify") return show(await verifyRevision(slug, value));
    if (op === "undo") return show(undoRevision(slug, value));
    if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CT_RESULT_FILE || value === "-")
      throw new UsageError("Only the owner can pin or unlock in a private interactive terminal.");
    const action = op === "pin" ? await preparePin(slug, await request(op, value), board) : prepareUnlock(slug, value);
    log(JSON.stringify(action.preview, null, 2));
    log("This changes protected intervals for revisions. Release approval is separate.");
    if (!await confirmAction(op, op + " for " + slug)) throw new UsageError("Cancelled. No changes recorded.");
    if (op === "pin") {
      const current = await preparePin(slug, await request(op, value), board);
      if (JSON.stringify(current.preview) !== JSON.stringify(action.preview)) throw new UsageError("Pin request changed during confirmation.");
    }
    return show({ ok: true, id: await action.save() });
  },
};
