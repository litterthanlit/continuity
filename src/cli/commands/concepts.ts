import { flagBool, flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { conceptBrief, conceptStatus, develop, prepareChoice, reviewConcepts, screen } from "../lib/concepts.js";
import { confirmAction, quoted } from "../lib/confirm-action.js";
import { log } from "../lib/log.js";
import { parseMemoryTags } from "../lib/memory.js";
import { emitResult } from "../lib/result.js";
import { libraryGuidance, parseLibraryTags, selectLibrary } from "../lib/library.js";

export const concepts: Command = {
  name: "concepts",
  summary: "Compare three motion studies, review originality and take a single concept to storyboard.",
  usage: [
    "ct concepts <project> [--brief [--memory [--tags product,dashboard]] [--library control,tracking]]",
    "ct concepts <project> --file <concepts.json>",
    "ct concepts <project> --review <critique.json>",
    "ct concepts <project> [--choice <choice.json> | --unattended <agent-choice.json>]",
    "ct concepts <project> --develop <new-project>",
  ].join("\n"),
  flags: {
    brief: "boolean", library: "string", memory: "boolean", tags: "string", file: "string", review: "string",
    choice: "string", unattended: "string", develop: "string",
  },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const brief = flagBool(a, "brief");
    const memory = flagBool(a, "memory");
    const modes = ["file", "review", "choice", "unattended", "develop"].filter(k => a.flags[k] !== undefined);
    if (modes.length + Number(brief) > 1) throw new UsageError("Choose one concept operation at a time.");
    if (memory && !brief) throw new UsageError("--memory requires --brief");
    if ("library" in a.flags && !brief) throw new UsageError("--library requires --brief");
    if (a.flags.tags !== undefined && !memory) throw new UsageError("--tags requires --brief --memory");
    if (process.env.CT_MCP === "1") {
      if (!brief) throw new UsageError("Only the concept brief is available through MCP.");
      if (memory && process.env.CT_MEMORY_MCP !== "1") throw new UsageError("Memory requires CT_MEMORY_MCP=1 on the MCP server.");
    }
    const show = (data: Record<string, unknown>) => {
      emitResult(data);
      if (process.env.CT_MCP !== "1") log(JSON.stringify(data, null, 2));
      return 0;
    };
    if (brief) {
      const data = conceptBrief(slug, memory ? parseMemoryTags(flagStr(a, "tags")) : undefined);
      if (!("library" in a.flags)) return show(data);
      const library = await selectLibrary({ tags: parseLibraryTags(flagStr(a, "library")), enabled: true });
      return show({ ...data, library, libraryGuidance });
    }
    const op = modes[0];
    if (!op) return show(conceptStatus(slug));
    const value = flagStr(a, op);
    if (!value?.trim()) throw new UsageError("Missing value for --" + op);
    if (op === "file") return show(screen(slug, value));
    if (op === "review") return show(reviewConcepts(slug, value));
    if (op === "develop") return show(develop(slug, requireSlug({ _: [value], flags: {} })));
    const by = op === "choice" ? "owner" : "agent";
    if (by === "owner" && (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CT_RESULT_FILE))
      throw new UsageError("Confirm your choice in a private interactive terminal.");
    const draft = prepareChoice(slug, value, by);
    if (by === "owner") {
      log(slug + " · " + draft.digest);
      log(quoted(draft.id) + " · " + quoted(draft.title) + "\nReason · " + quoted(draft.words));
      if (!await confirmAction("choose", "your concept decision for " + slug))
        throw new UsageError("Choice cancelled. Confirm in a private interactive terminal.");
    }
    return show(draft.save());
  },
};
