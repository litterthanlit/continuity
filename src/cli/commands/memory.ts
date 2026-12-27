import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { flagStr, requireSlug, UsageError, type Args } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { confirmAction, quoted } from "../lib/confirm-action.js";
import { log } from "../lib/log.js";
import { applyChange, evidenceList, inspectMemory, parseMemoryTags, previewChange, proposeMemory, type Action } from "../lib/memory.js";
import { memoryHome } from "../lib/memory-store.js";
import { verifyPrivateFile } from "../lib/private-files.js";

const token = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const transfer = z.strictObject({
  version: z.literal(1),
  scope: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("brand"), id: token }),
    z.strictObject({ kind: z.literal("personal") }),
  ]),
  statement: z.string().min(1).max(240),
  tags: z.array(token).max(5),
  exception: z.string().min(1).max(160).optional(),
});

function importRecord(file: string): Action {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 8192) throw new UsageError("Choose one exported preference file.");
  verifyPrivateFile(file);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size > 8192) throw Error();
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(fd));
    const { scope, statement, tags, exception } = transfer.parse(JSON.parse(raw));
    if (new Set(tags).size !== tags.length) throw Error();
    return { kind: "import", wording: { scope, statement, tags, exception } };
  } catch {
    throw new UsageError("Invalid preference. Only import a single reviewed statement exported by ct memory.");
  } finally {
    closeSync(fd);
  }
}

function review(slug: string, action: Action) {
  const preview = previewChange(slug, action);
  log(slug + " · " + action.kind);
  if (preview.label) log("Brand " + preview.label + " · This changes which brand preferences this project can use.");
  if (preview.source) {
    const { id, kind, words, ...context } = preview.source;
    log("Private evidence " + id + " · " + kind + " · " + quoted(words!));
    if ("choice" in context) {
      log("Concept " + context.choice + " · " + context.digest);
    } else if ("options" in context) {
      const [a, b] = context.options;
      log("A · iteration #" + a.iteration + "    B · iteration #" + b.iteration + "    Choice · " + context.outcome);
    } else {
      if (context.cut) log("Iteration #" + context.cut.iteration);
      if (context.scene) log("Scene " + quoted(context.scene));
      if (context.planning) {
        log("Board " + context.planning.board);
        if (context.planning.panel) log("Panel " + quoted(context.planning.panel));
        if (context.planning.animatic) log("Animatic " + context.planning.animatic);
      }
      if (context.time !== undefined) log("Time " + context.time + "s");
    }
  }
  if (preview.wording) {
    const { scope, statement, tags, exception } = preview.wording;
    log(scope.kind === "brand" ? "Brand · " + scope.id : "Personal · all projects that ask for memory");
    log("Statement " + quoted(statement));
    log("Requires " + (tags.join(", ") || "no tags"));
    if (exception) log("Except " + quoted(exception));
    if (action.kind === "approve" || action.kind === "import")
      log("Check for client names, quotes and private details. Confirm only wording safe to reuse in this scope.");
    if (action.kind === "revoke") log("Removes this preference for every project in its scope. Separate exports will remain.");
    if (action.kind === "export") log("Only the scope, statement, tags and exception will be saved in the private memory directory.");
  }
  return preview;
}

function allowed(a: Args, names: string[]) {
  const bad = Object.keys(a.flags).find(k => !names.includes(k));
  if (bad) throw new UsageError("Unexpected --" + bad + " for this memory operation.");
}

function required(a: Args, name: string) {
  const value = flagStr(a, name);
  if (!value) throw new UsageError("Missing --" + name);
  return value;
}

function change(a: Args): Action {
  const [kind, , id] = a._;
  if (kind === "link") {
    allowed(a, ["brand"]);
    return { kind, brand: required(a, "brand") };
  }
  if (kind === "import") {
    allowed(a, ["file"]);
    return importRecord(required(a, "file"));
  }
  allowed(a, []);
  if (kind === "unlink") return { kind };
  if (kind !== "approve" && kind !== "revoke" && kind !== "dismiss" && kind !== "export")
    throw new UsageError("Unknown memory operation.");
  if (!/^p-[a-f0-9]{32}$/.test(id ?? "")) throw new UsageError("Give the full preference ID.");
  return { kind, id };
}

export const memory: Command = {
  name: "memory",
  summary: "Review project feedback, propose private preferences and control their reuse in future plans.",
  usage: [
    "ct memory show <project> [--tags product,dashboard]",
    "ct memory propose <project> [--from d1 --scope personal|brand --statement <text> [--tags product,dashboard] [--except <text>]]",
    "ct memory link <project> --brand <id>",
    "ct memory unlink <project>",
    "ct memory approve|dismiss|revoke|export <project> <id>",
    "ct memory import <project> --file <path>",
  ].join("\n       "),
  flags: { tags: "string", from: "string", scope: "string", statement: "string", except: "string", brand: "string", file: "string" },
  positionals: 3,
  async run(a) {
    const [op] = a._;
    if (process.env.CT_MCP === "1" || process.env.CT_RESULT_FILE)
      throw new UsageError("Manage creative memory directly in the CLI. Machine-readable tools can only request approved director references.");
    if (!["show", "propose", "link", "unlink", "approve", "dismiss", "revoke", "export", "import"].includes(op))
      throw new UsageError("Choose a memory operation.");
    if (a._.length > 2 && !["approve", "dismiss", "revoke", "export"].includes(op))
      throw new UsageError("Unexpected extra memory argument.");
    const slug = requireSlug({ ...a, _: a._.slice(1) });
    if (process.env.CT_MEMORY === "off") {
      if (op !== "show") throw new UsageError("Memory is disabled by CT_MEMORY=off.");
      log("Creative memory disabled.");
      return 0;
    }
    if (op === "show") {
      allowed(a, ["tags"]);
      const tags = flagStr(a, "tags");
      const data = inspectMemory(slug, tags === undefined ? undefined : parseMemoryTags(tags));
      log(slug + " · " + (data.brand ? "brand " + data.brand : "no brand linked"));
      for (const [status, rows] of [["Approved", data.active], ["Pending", data.pending]] as const) {
        log(status + " · " + rows.length);
        for (const item of rows) log(JSON.stringify(item));
      }
      return 0;
    }
    if (op === "propose") {
      allowed(a, ["from", "scope", "statement", "tags", "except"]);
      if (Object.keys(a.flags).length === 0) {
        const choices = evidenceList(slug);
        if (!choices.length) log("No eligible owner decisions with reasons yet.");
        for (const row of choices) log(row.id + " · " + row.kind);
        return 0;
      }
      const id = proposeMemory(slug, required(a, "from"), required(a, "scope"), required(a, "statement"),
        parseMemoryTags(flagStr(a, "tags")), flagStr(a, "except"));
      log("Pending " + id + " · the director cannot use this yet.");
      return 0;
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new UsageError("This action requires an interactive terminal.");
    const action = change(a);
    const preview = review(slug, action);
    if (!await confirmAction(action.kind, "this memory change")) {
      log("Cancelled. Memory unchanged.");
      return 1;
    }
    if (action.kind === "export") {
      const current = previewChange(slug, action);
      if (JSON.stringify(current) !== JSON.stringify(preview)) throw Error("The preference changed during review.");
      const path = join(memoryHome(), action.id + ".json");
      writeFileSync(path, JSON.stringify(current.wording, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      log("Saved " + quoted(path));
    } else {
      const id = applyChange(slug, change(a), preview);
      log("Saved " + op + (id ? " · " + id : ""));
    }
    return 0;
  },
};
