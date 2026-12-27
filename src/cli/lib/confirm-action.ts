import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";

// Quoted review text never gets to move the terminal cursor or reorder surrounding text.
export const quoted = (s: string) => JSON.stringify(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu,
  ch => "\\u{" + ch.codePointAt(0)!.toString(16) + "}");

/** Checks deliberate operator input. A terminal does not establish a person's identity. */
export async function confirmAction(verb: string, subject: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CT_MCP === "1" || process.env.CT_RESULT_FILE) return false;
  const challenge = verb + " " + randomBytes(4).toString("hex");
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal: true, historySize: 0 });
  reader.on("SIGINT", () => reader.close());
  const closed = new Promise<undefined>(resolve => reader.once("close", () => resolve(undefined)));
  try {
    const prompt = 'Type "' + challenge + '" to confirm ' + subject + '. Anything else cancels. ';
    return await Promise.race([closed, reader.question(prompt)]) === challenge;
  } finally {
    reader.close();
  }
}
