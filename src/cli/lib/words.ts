/** Words somebody typed, read from a file or a pipe and kept byte for byte. */
import { isUtf8 } from "node:buffer";
import { readFileSync } from "node:fs";
import { buffer } from "node:stream/consumers";
import { UsageError } from "./args.js";

/** The text of `--<flag> <file>` (`-` is stdin), without the one newline a heredoc adds. */
export async function readWords(flag: string, file: string): Promise<string> {
  if (file === "-" && process.stdin.isTTY) throw new UsageError(`--${flag} - reads the words from a pipe or heredoc, and stdin is a terminal`);
  let bytes: Buffer;
  try {
    // The stream, not readFileSync(0), which can fail with EAGAIN on a pipe (see `score`).
    bytes = file === "-" ? await buffer(process.stdin) : readFileSync(file);
  } catch (e) {
    throw new UsageError(`cannot read --${flag} ${file}: ${(e as Error).message}`);
  }
  // Decoding would put a replacement character where the bytes were.
  if (!isUtf8(bytes)) throw new UsageError(`--${flag} ${file} is not valid UTF-8: save it as UTF-8, so the words are kept as typed`);
  const text = bytes.toString("utf8");
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}
