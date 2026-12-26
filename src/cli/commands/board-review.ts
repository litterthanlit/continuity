import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { flagBool, flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { boardArtifact } from "../lib/board-artifact.js";
import { prepareChoice, reviewStatus, saveChoice, scopes, type Choice, type Scope } from "../lib/board-decisions.js";
import type { Command } from "../lib/command.js";
import { log, printable } from "../lib/log.js";
import { emitResult } from "../lib/result.js";

type Review = ReturnType<typeof reviewStatus>;
function describe(slug: string, r: Review) {
  log([slug, r.cut === null ? "master" : r.cut + "s", r.aspect, "board " + r.digest.slice(0, 12)].join(" · "));
  log(printable(r.page));
  if (r.animatic) log("Animatic " + r.animatic.digest.slice(0, 12) + " · " + printable(r.animatic.page));
  log("Critique · " + (r.critique.ready ? "ready" : "pending"));
  log("Look (" + r.look.reference + ") · " + r.look.state);
  for (const p of r.panels) log("  " + p.id + " · " + (p.rev ?? p.revision!.slice(0, 8)) + " · " + p.state);
  log("Timing · " + r.timing.state);
  for (const c of r.timingChanges) log("  Recheck " + printable(c.panel) + " · " + c.changes.join(", "));
  for (const msg of r.blockers) log("  " + printable(msg));
  log((r.panel ?? r.scope) + (r.approved ? " · approved for planning" : " · review required"));
}

// A terminal records explicit operator intent. It cannot authenticate the person controlling it.
async function confirm(status: Review, decision: Choice): Promise<string | null | undefined> {
  const { targets, undoes } = prepareChoice(status, decision);
  if (undoes) log("Undo " + status.history.find((r) => r.id === undoes)!.decision + " · " + undoes);
  log(targets.map((t) => t.key + " " + t.revision.slice(0, 8)).join(" · "));
  log("Review the linked evidence before deciding. Planning only. This does not approve release.");
  const challenge = decision + " " + randomBytes(3).toString("hex");
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (hidden) done();
      else process.stdout.write(chunk, done);
    },
  });
  const reader = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  reader.on("SIGINT", () => reader.close());
  const closed = new Promise<undefined>((resolve) => reader.once("close", () => resolve(undefined)));
  try {
    const answer = await Promise.race([closed, reader.question('Type "' + challenge + '" to confirm, anything else to cancel. ')]);
    if (answer !== challenge) return;
    process.stdout.write("Optional private reason (hidden, Enter to skip). ");
    hidden = true;
    const words = await Promise.race([closed, reader.question("")]);
    if (words !== undefined) return words.trim() ? words : null;
  } finally {
    reader.close();
    log("");
  }
}

export const boardReview: Command = {
  name: "board-review",
  summary: "Inspect storyboard decisions or confirm a planning decision at an interactive terminal.",
  usage:
    "ct board-review <project> [--cut 15] [--aspect 9:16] [--scope all|look|composition|timing] [--panel id] [--json] [--require]\n" +
    "       ct board-review <project> [--cut 15] [--aspect 9:16] --decision approve|reject [--scope all|look|composition|timing] [--panel id]\n" +
    "       ct board-review <project> [--cut 15] [--aspect 9:16] --decision undo",
  flags: { cut: "number", aspect: "string", scope: "string", panel: "string", json: "boolean", require: "boolean", decision: "string" },
  positionals: 1,
  async run(args) {
    const slug = requireSlug(args),
      panel = flagStr(args, "panel"),
      requested = flagStr(args, "scope");
    const scope = (requested ?? (panel === undefined ? "all" : "composition")) as Scope;
    const decision = flagStr(args, "decision");
    const json = flagBool(args, "json"),
      required = flagBool(args, "require");
    if (!scopes.includes(scope)) throw new UsageError("Choose --scope all, look, composition or timing.");
    if (panel !== undefined && (scope !== "composition" || !panel))
      throw new UsageError("--panel needs a panel id and selects composition.");
    if (decision !== undefined) {
      if (decision !== "approve" && decision !== "reject" && decision !== "undo")
        throw new UsageError("Choose --decision approve, reject or undo.");
      if (decision === "undo" && (requested !== undefined || panel !== undefined))
        throw new UsageError("Undo applies to the last decision. Omit --panel and --scope.");
      if (json || required || process.env.CT_RESULT_FILE || process.env.CT_MCP === "1" || !process.stdin.isTTY || !process.stdout.isTTY)
        throw new UsageError("Decisions require an interactive terminal. JSON, MCP, --require and pipes are read-only.");
    }
    const a = await boardArtifact(slug, flagNum(args, "cut"), flagStr(args, "aspect"));
    const status = reviewStatus(a, { scope, panel });
    if (!json) describe(slug, status);
    if (decision !== undefined) {
      const reason = await confirm(status, decision);
      if (reason === undefined) {
        log("Cancelled. No decision saved.");
        return 1;
      }
      const id = saveChoice(a, status, decision, reason);
      log("Saved " + decision + " · " + id);
      return 0;
    }
    const result = { ...status, ok: !required || status.approved };
    emitResult(result);
    if (json) log(JSON.stringify(result));
    return result.ok ? 0 : 1;
  },
};
