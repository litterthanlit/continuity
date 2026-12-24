import type { Args } from "./args.js";

/** What a flag takes: nothing (or true/false), one number, a comma-separated list of numbers, or text. */
export type FlagKind = "boolean" | "number" | "numbers" | "string";

export interface Command {
  name: string;
  summary: string;
  usage: string;
  /** Every flag `run` reads. Any other is refused, so a misspelt one is not silently ignored. */
  flags: Record<string, FlagKind>;
  /** The most arguments it takes besides its flags. */
  positionals: number;
  run(args: Args): Promise<number>;
}
