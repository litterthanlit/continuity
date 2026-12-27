import { flagBool, flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { confirmAction } from "../lib/confirm-action.js";
import {
  browseLibrary, libraryGuidance, libraryQueue, parseLibraryTags, parseSuggestion,
  preparePromotion, prepareRemoval, selectLibrary, suggestLibrary,
} from "../lib/library.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { regularFile } from "../lib/revision-store.js";
import { readWords } from "../lib/words.js";

const template = {
  version: 1, title: "", category: "UI proof", tags: ["confirmation"], board: "", scene: "",
  from: 0, to: 1, principle: "", why: "", failure: "", applies: "", example: "",
  outcome: "reference", rights: "", usage: "private",
};

export const library: Command = {
  name: "library",
  summary: "Study curated motion excerpts, find a cited principle or queue a reviewed board-to-film comparison.",
  usage: [
    "ct library [project] [--browse | --tags control,tracking]",
    "ct library --template",
    "ct library <project> [--suggest <suggestion.json|-> | --queue]",
    "ct library <project> --promote <entry/id> --scope private|studio --reviewer <name>",
    "ct library <project> --remove <entry/id>",
    "ct library [--remove <studio/id> | --restore <studio/id>]",
  ].join("\n"),
  flags: {
    browse: "boolean", tags: "string", template: "boolean", suggest: "string", queue: "boolean",
    promote: "string", scope: "string", reviewer: "string", remove: "string", restore: "string",
  },
  positionals: 1,
  async run(a) {
    const slug = a._.length ? requireSlug(a) : undefined;
    const modes = Object.keys(a.flags).filter(key => key !== "reviewer" && key !== "scope");
    const mode = modes[0];
    const value = flagStr(a, mode);
    const mcp = process.env.CT_MCP === "1";
    if (modes.length > 1 || (mode !== "promote" && ("reviewer" in a.flags || "scope" in a.flags)))
      throw new UsageError("Choose one library operation. Only promotion takes --reviewer and --scope.");
    if (mode && (["queue", "template", "browse"].includes(mode) ? !flagBool(a, mode) : !value?.trim()))
      throw new UsageError("Missing or empty library option.");
    if (mcp && (slug || mode !== "tags")) throw new UsageError("MCP can retrieve studio citations only.");
    const show = (data: Record<string, unknown>) => {
      emitResult(data);
      if (!mcp) log(JSON.stringify(data, null, 2));
      return 0;
    };
    if (!mode || mode === "browse") return show(await browseLibrary(slug, flagBool(a, "browse")));
    if (mode === "template") {
      if (slug) throw new UsageError("Use --template without a project.");
      return show(template);
    }
    if (mode === "tags") {
      const entries = await selectLibrary({ project: slug, enabled: true, tags: parseLibraryTags(value) });
      return show({ entries, guidance: libraryGuidance });
    }
    if (mode === "queue") return show({ entries: libraryQueue(requireSlug(a)) });
    if (mode === "suggest") {
      const source = requireSlug(a);
      if (value !== "-" && regularFile(value!).size > 64 * 1024) throw new UsageError("Suggestion is too large.");
      const data = parseSuggestion(Buffer.from(await readWords(mode, value!)));
      return show(await suggestLibrary(source, data));
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CT_RESULT_FILE)
      throw new UsageError("Only the owner can curate entries in a private interactive terminal.");
    const promotion = async () => {
      const scope = flagStr(a, "scope"), reviewer = flagStr(a, "reviewer");
      if (!reviewer || (scope !== "private" && scope !== "studio")) throw new UsageError("Give --reviewer and --scope private or studio.");
      return preparePromotion(requireSlug(a), value!, scope, reviewer);
    };
    const action = mode === "promote" ? await promotion() : prepareRemoval(slug, value!, mode === "restore");
    log(JSON.stringify(action.preview, null, 2));
    if (mode === "promote") {
      log("Review the comparison (timing study on the left, rendered film on the right) and the original playback.");
      log(flagStr(a, "scope") === "studio"
        ? "Confirm rights to share this still, project name, reviewer and lesson across projects and MCP in this workspace."
        : "Confirm rights to use this still and lesson privately in this project.");
    }
    if (!await confirmAction(mode, "this library change")) throw new UsageError("Cancelled. The library is unchanged.");
    return show(await action.save());
  },
};
