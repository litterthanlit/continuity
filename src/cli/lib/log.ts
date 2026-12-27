const tty = process.stdout.isTTY;
const c = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);

export const color = {
  dim: c("2"),
  bold: c("1"),
  red: c("31"),
  green: c("32"),
  yellow: c("33"),
  cyan: c("36"),
};

export const log = (...s: unknown[]) => console.log(...s);
export const step = (s: string) => console.log(color.cyan("◆ ") + s);
export const ok = (s: string) => console.log(color.green("✔ ") + s);
export const warn = (s: string) => console.log(color.yellow("▲ ") + s);
export const fail = (s: string) => console.log(color.red("✖ ") + s);

/** Where a terminal or a markdown reader may start a new line. */
export const LINE_BREAK = /\r\n|[\n\r\v\f\x85\u2028\u2029]/g;

/** Text from a record, as one safe piece of a line: control characters are shown, not sent. A tab stays. */
export const printable = (s: string) =>
  s.replace(/[\p{Cc}\u2028\u2029]/gu, (ch) => {
    const code = ch.charCodeAt(0);
    return ch === "\t" ? ch : code > 0xff ? `\\u${code.toString(16)}` : `\\x${code.toString(16).padStart(2, "0")}`;
  });

/** Someone's words in one short line: the first that says anything, cut at 100 code points. */
export function excerpt(text: string): string {
  // By code point, so that a cut never splits an emoji.
  const line = Array.from(text.split(LINE_BREAK).find((l) => l.trim()) ?? "");
  return printable(line.slice(0, 100).join("").replace(/\t/g, " ")) + (line.length > 100 ? "…" : "");
}

export function secs(ms: number) {
  return (ms / 1000).toFixed(1) + "s";
}
