import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { screening, type Dirs } from "./judge.js";

/** Generate an offline copy of a single pass. No brief text, paths, run names or score data enter the HTML. */
export function writeScreening(dirs: Dirs, cmp: string, pass: number) {
  const pairs = screening(dirs, cmp, pass);
  const encode = (file: string) => "data:video/mp4;base64," + readFileSync(file, "base64");
  const data = pairs.map(({ id, A, B }) => ({ id, A: encode(A), B: encode(B) }));
  const payload = JSON.stringify({ cmp, pass, pairs: data }).replaceAll("<", "\\u003c");
  const template = readFileSync(new URL("./screen.html", import.meta.url), "utf8");
  const folder = join(dirs.out, "screenings", cmp);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `pass-${pass}.html`);
  writeFileSync(file, template.replace("/*SCREENING*/", () => payload), { mode: 0o600 });
  return file;
}
