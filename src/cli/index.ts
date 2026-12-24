#!/usr/bin/env node
import { COMMANDS } from "./commands/index.js";
import { parseArgs, UsageError, validateArgs } from "./lib/args.js";
import { color, fail, log } from "./lib/log.js";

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
  const args = parseArgs(rest, cmd.flags);
  if (args.flags.help || args.flags.h) {
    log(`${cmd.summary}\n\nusage: ${cmd.usage}`);
    return 0;
  }
  try {
    validateArgs(args, cmd);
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

/** An expected failure is told by its message; a bug in ct keeps its stack. */
function crash(e: unknown): void {
  if (!(e instanceof Error)) return fail(String(e));
  const bug = e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError;
  if (bug || process.env.CT_DEBUG) return fail(e.stack ?? e.message);
  fail(e.message);
  log("set CT_DEBUG=1 for the stack trace");
}

main().then(exit, (e) => {
  crash(e);
  exit(1);
});
