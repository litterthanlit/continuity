#!/usr/bin/env node
import { campaign } from "./commands/campaign.js";
import { proof } from "./commands/proof.js";
import { critic } from "./commands/critic.js";
import { mix } from "./commands/mix.js";
import { release } from "./commands/release.js";
import { review } from "./commands/review.js";
import { direction } from "./commands/direction.js";
import { beats } from "./commands/beats.js";
import { build } from "./commands/build.js";
import { check } from "./commands/check.js";
import { docs } from "./commands/docs.js";
import { doctor } from "./commands/doctor.js";
import { gateStatus } from "./commands/gate-status.js";
import { init } from "./commands/init.js";
import { compare, restore, score, verdict } from "./commands/iterate.js";
import { licenses } from "./commands/licenses.js";
import { lint } from "./commands/lint.js";
import { mcp } from "./commands/mcp.js";
import { motion, strip } from "./commands/motion.js";
import { newProject } from "./commands/new.js";
import { render } from "./commands/render.js";
import { reportCmd } from "./commands/report.js";
import { sheet } from "./commands/sheet.js";
import { status } from "./commands/status.js";
import { stills } from "./commands/stills.js";
import { timeline } from "./commands/timeline.js";
import { parseArgs, UsageError } from "./lib/args.js";
import type { Command } from "./lib/command.js";
import { color, fail, log } from "./lib/log.js";

const COMMANDS: Command[] = [
  init,
  newProject,
  campaign,
  direction,
  mix,
  review,
  critic,
  proof,
  release,
  build,
  lint,
  check,
  timeline,
  stills,
  sheet,
  strip,
  render,
  motion,
  beats,
  status,
  score,
  compare,
  verdict,
  restore,
  reportCmd,
  docs,
  licenses,
  gateStatus,
  doctor,
  mcp,
];

function help() {
  log(`${color.bold("continuity")} — motion design as code, with eyes.

${color.bold("Loop:")} direction → lint → check → review → score → fix → render → release → report

${COMMANDS.map((c) => `  ${c.name.padEnd(10)} ${c.summary}`).join("\n")}

Run \`npx ct <command> --help\` for options.`);
}

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === "help" || name === "--help" || name === "-h") {
    help();
    return 0;
  }
  const cmd = COMMANDS.find((c) => c.name === name);
  if (!cmd) {
    fail(`unknown command "${name}"`);
    help();
    return 2;
  }
  const args = parseArgs(rest);
  if (args.flags.help || args.flags.h) {
    log(`${cmd.summary}\n\nusage: ${cmd.usage}`);
    return 0;
  }
  try {
    return await cmd.run(args);
  } catch (e) {
    if (e instanceof UsageError) {
      fail(e.message);
      log(`usage: ${cmd.usage}`);
      return 2;
    }
    throw e;
  }
}

/**
 * Exit once stdout and stderr have drained. On POSIX a pipe is written asynchronously, so exiting
 * straight after printing cuts a large `--json` document off at the pipe's buffer (64 KB).
 */
function exit(code: number): void {
  process.exitCode = code;
  const done = () => process.exit(code);
  // A reader that went away (`ct … | head -1`) must not hang or crash the exit.
  process.stdout.once("error", done);
  process.stderr.once("error", done);
  process.stdout.write("", () => process.stderr.write("", done));
}

main().then(exit, (e) => {
  fail(e instanceof Error ? e.stack ?? e.message : String(e));
  exit(1);
});
