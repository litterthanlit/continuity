import { buildProject } from "../../build/build.js";
import { flagBool, requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { productProof } from "../lib/proof.js";
import { report } from "../lib/project.js";
import { emitResult } from "../lib/result.js";

export const proof: Command = {
  name: "proof",
  summary: "Check compiled product copy, animated claims, brand tokens and pinned evidence.",
  usage: "ct proof <project> [--json]",
  flags: { json: "boolean" },
  positionals: 1,
  async run(a) {
    const build = await buildProject(requireSlug(a), { write: false });
    const data = productProof(build);
    const findings = [...build.findings, ...data.issues];
    const ok = build.ok && data.issues.length === 0;
    const result = { ...data, hash: build.hash, ok, findings };
    emitResult(result);
    if (flagBool(a, "json")) log(JSON.stringify(result, null, 2));
    else {
      if (data.sha256) log("assets/product.json · " + data.sha256);
      for (const b of data.inventory) log([b.element, b.kind ?? "unmapped", b.text, b.source].filter(Boolean).join(" · "));
      report("proof", findings);
    }
    return ok ? 0 : 1;
  },
};
