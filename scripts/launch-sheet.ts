// Run from the checkout after ct check example-launch. Leave the historical review intact.
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildProject } from "../src/build/build.js";
import { sourceHash } from "../src/build/hash.js";
import { productProof } from "../src/cli/lib/proof.js";
import { iterationDir, readState } from "../src/cli/lib/store.js";

const slug = "example-launch";
const build = await buildProject(slug, { write: false });
const it = readState(slug).iterations.at(-1);
if (!build.ok || !build.timeline || !build.storyboard || !it?.gate?.ok || it.gate.warnings || it.hash !== build.hash) {
  throw new Error("Run ct check example-launch and resolve findings before refreshing the README");
}
if (productProof(build).issues.length) throw new Error("Resolve ct proof example-launch findings first");

const { duration, fps } = build.timeline;
const facts = `${duration}s ${build.storyboard.format.aspect} launch film (${Math.round(duration * fps)} frames at ${fps} fps)`;
const readme = readFileSync("README.md", "utf8");
const pattern = /\*\*example-launch\*\* — [^|\n]+? for Continuity itself/;
if (!pattern.test(readme)) throw new Error("Missing example-launch row");

execFileSync(process.execPath, ["bin/ct.mjs", "sheet", slug], { stdio: "inherit" });
if (sourceHash(slug).combined !== build.hash || readState(slug).iterations.at(-1)?.n !== it.n) {
  throw new Error("Cut changed during capture");
}
copyFileSync(join(iterationDir(slug, it.n), "sheet.png"), "docs/example-launch.png");
writeFileSync("README.md", readme.replace(pattern, `**example-launch** — ${facts} for Continuity itself`));
