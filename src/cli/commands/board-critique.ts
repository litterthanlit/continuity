import { flagBool, flagNum, flagStr, requireSlug } from "../lib/args.js";
import { boardArtifact } from "../lib/board-artifact.js";
import { reviewBoard } from "../lib/board-critique.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { readWords } from "../lib/words.js";

export const boardCritique: Command = {
  name: "board-critique",
  summary: "Prepare a visual review or save an independent written critique of this exact storyboard.",
  usage: "ct board-critique <project> [--cut 15] [--aspect 9:16] [--file <path|->] [--json]",
  flags: { cut: "number", aspect: "string", file: "string", json: "boolean" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a),
      file = flagStr(a, "file");
    const text = file === undefined ? undefined : await readWords("file", file);
    const artifact = await boardArtifact(slug, flagNum(a, "cut"), flagStr(a, "aspect"));
    const packet = await reviewBoard(artifact, text);
    emitResult(packet, true);
    if (flagBool(a, "json")) log(JSON.stringify(packet, null, 2));
    else {
      log(packet.page);
      if (packet.saved) log("Private critique saved to " + packet.saved);
      for (const d of packet.diagnostics) log(d.severity + " · " + d.panel + " f" + d.frame + " · " + d.message);
      if (packet.status.ready) log("The critic recommends presenting this board. Owner approval is separate.");
      else log(packet.status.blockers.join("\n"));
      if (!packet.saved) {
        log(packet.instructions.join("\n"));
        log("Submit this completed template with --file <path> or pipe it with --file -");
        log(JSON.stringify(packet.template, null, 2));
      }
    }
    return 0;
  },
};
