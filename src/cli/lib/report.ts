/**
 * The two files `ct report` writes. report.md is committed, so it is built only from the fields
 * named in SharedFacts. The words people said (notes, critique, reasons) go to review.md, which
 * Git ignores.
 */
import { LINE_BREAK, printable } from "./log.js";
import { fmtTime } from "./times.js";

/** Everything the shared report may say. A field not named here cannot reach it. */
export interface SharedFacts {
  title: string;
  logline?: string;
  direction?: { profile: string; hook: string; action: string; payoff: string; claims: { kind: string; text: string; source?: string }[] };
  proof?: {
    origin?: string;
    sha256?: string;
    blocked: { rule: string; message: string }[];
    inventory: { element: string; kind?: string; text: string; source?: string }[];
  };
  format?: { aspect: string; width: number; height: number; fps: number; duration: number; theme: string };
  scenes: { id: string; start: number; duration: number; intent: string; transition: string }[];
  iteration: number;
  best: boolean;
  hash: string;
  earlierBest?: number;
  playback?: { value: string; state: string };
  audio?: { present: false } | { present: true; lufs: string; truePeakDb: string };
  critic?: { mode: string; issues: number; shots: number };
  /** `exceptions`: a justification was recorded. Its text is private. */
  release?: { at: string; exceptions: boolean };
  coverage?: string;
  deep?: "requested" | "no applicable fade assertions";
  gate?: { ok: boolean; errors: number; warnings: number };
  scores?: { axes: { axis: string; score: number }[]; mean: number };
  render?: { file: string; draft: boolean; width?: number; height?: number };
  /** Engine findings, already limited to what is listed; the counts cover all of them. */
  findings: { rule: string; element?: string; scene?: string; time?: number; message: string }[];
  errors: number;
  warnings: number;
  sheet: boolean;
  history: PickFacts[];
  privateNotes: boolean;
}

/** A decision without its words. `by` is absent for one recorded before that was kept. */
export interface PickFacts {
  a: number;
  b: number;
  winner: number | "tie" | "neither" | "later";
  by?: "owner" | "agent";
}

export function pickLabel(p: PickFacts, mark = ""): string {
  const winner = typeof p.winner === "number" ? `${mark}#${p.winner}${mark}` : p.winner;
  return `#${p.a} vs #${p.b} → ${winner}${p.by ? ` (${p.by})` : ""}`;
}

export function sharedReport(f: SharedFacts): string {
  const lines: string[] = [`# ${f.title}`, ""];
  if (f.logline) lines.push(`> ${f.logline}`, "");
  const d = f.direction;
  if (d) {
    lines.push(`**Direction** · ${d.profile}`, "", `${d.hook} → ${d.action} → ${d.payoff}`, "");
    for (const c of d.claims) lines.push(`- ${c.kind} · ${c.text}${c.source ? " · " + c.source : ""}`);
    lines.push("");
  }
  const proof = f.proof;
  if (proof) {
    lines.push("## Product evidence", "");
    if (proof.sha256) lines.push(proof.origin ?? "Unresolved source", "", "SHA-256 `" + proof.sha256 + "`", "");
    for (const b of proof.blocked) lines.push("- **Blocked** " + b.rule + " · " + b.message);
    for (const item of proof.inventory) lines.push("- " + [item.element, item.kind ?? "unmapped", item.text, item.source].filter(Boolean).join(" · "));
    lines.push("");
  }
  const fmt = f.format;
  if (fmt) {
    lines.push(`**Format:** ${fmt.aspect} · ${fmt.width}×${fmt.height} · ${fmt.fps}fps · ${fmt.duration}s · theme \`${fmt.theme}\``, "");
    lines.push("| # | Scene | In | Duration | Intent | Transition out |", "|---|---|---|---|---|---|");
    f.scenes.forEach((s, i) => lines.push(`| ${i + 1} | \`${s.id}\` | ${fmtTime(s.start)} | ${s.duration}s | ${s.intent} | ${s.transition} |`));
    lines.push("");
  }
  lines.push(`## Iteration #${f.iteration}${f.best ? " (best)" : ""}`, "");
  lines.push(`- Sources: \`${f.hash}\``);
  if (f.earlierBest) lines.push(`- Earlier best: #${f.earlierBest} (excluded from this report)`);
  if (f.playback) lines.push(`- Playback: ${f.playback.value} (${f.playback.state})`);
  if (f.audio) lines.push(f.audio.present ? `- Audio · ${f.audio.lufs} LUFS · ${f.audio.truePeakDb} dBTP` : "- Audio · silent");
  if (f.critic) lines.push(`- Independent critic · ${f.critic.mode} · Technical issues ${f.critic.issues} · Shots ${f.critic.shots}`);
  if (f.release) lines.push(`- Released: ${f.release.at} · ${f.release.exceptions ? "documented exceptions" : "no exceptions"}`);
  else lines.push("- Release pending");
  if (f.coverage) lines.push("- " + f.coverage);
  if (f.deep) lines.push("- Deep check " + (f.deep === "requested" ? f.deep : "· " + f.deep));
  if (f.gate) lines.push(`- Gate: ${f.gate.ok ? "✅ pass" : "❌ fail"} — ${f.gate.errors} errors, ${f.gate.warnings} warnings`);
  if (f.scores) lines.push(`- Critique: ${f.scores.axes.map((s) => `${s.axis} ${s.score}`).join(" · ")} (mean ${f.scores.mean})`);
  if (f.render) lines.push(`- Render: \`${f.render.file}\`${f.render.width && f.render.height ? " · " + f.render.width + "×" + f.render.height : ""}${f.render.draft ? " (draft)" : ""}`);
  lines.push("");
  if (f.findings.length) {
    lines.push(`### Known issues (${f.errors} errors, ${f.warnings} warnings)`, "");
    for (const i of f.findings) lines.push(`- **${i.rule}** ${i.element ?? i.scene ?? ""}${i.time !== undefined ? ` @${fmtTime(i.time)}` : ""} — ${i.message}`);
    lines.push("");
  }
  if (f.sheet) lines.push("![contact sheet](sheet.png)", "");
  if (f.history.length) {
    lines.push("## History", "");
    for (const v of f.history) lines.push(`- ${pickLabel(v, "**")}`);
    lines.push("");
  }
  if (f.privateNotes) lines.push("Review notes are kept locally in .continuity/review.md and are not shared.", "");
  return lines.join("\n");
}

export interface PrivateWords {
  slug: string;
  iteration: number;
  note?: string;
  critique?: string;
  /** The iteration has scores, so a missing critique is worth saying. */
  scored?: boolean;
  /** The id of the newest review, when its record cannot be read. */
  unreadable?: string;
  /** The newest critique has a file, or names one, that cannot be shown. */
  lost?: { problem: "missing" | "unreadable"; review?: string };
  justification?: string;
  directionReason?: string;
  verdicts: { label: string; reason: string }[];
  /** Never counted towards `privateNotes`: the shared report does not show that there is any. */
  feedback?: { label: string; words: string }[];
}

/** `text` as typed, with every line after its first indented: none of them can pass for an entry of its own. */
const indented = (text: string, by: string) => text.replace(LINE_BREAK, (end) => end + by);

/** Every line indented, the first too: as a block of its own it can hold no heading. */
const block = (text?: string) => text && "    " + indented(text, "    ");

export function privateReview(w: PrivateWords): string {
  const lines = [`# Private review · ${w.slug} · iteration #${w.iteration}`, ""];
  const section = (title: string, text?: string) => {
    if (text) lines.push(`## ${title}`, "", text, "");
  };
  section("Feedback", w.feedback?.map((f) => `### ${printable(f.label)}\n\n${block(f.words)}`).join("\n\n"));
  section("Direction", block(w.directionReason));
  section("Note", block(w.note));
  section("Release justification", block(w.justification));
  section("Verdicts", w.verdicts.map((v) => `- ${v.label} — ${indented(v.reason, "      ")}`).join("\n"));
  const lost = w.lost && (w.lost.problem === "missing"
    ? `The latest review (${w.lost.review}) names a critique file that is missing, so it is not shown.`
    : `${w.lost.review ? `The critique of the latest review (${w.lost.review})` : "critique.md"} cannot be read, so it is not shown.`);
  const gap = w.unreadable
    ? `The latest review (${w.unreadable}) is unreadable, so its critique is not shown.`
    : lost ?? (w.scored ? "No critique was saved with this review." : undefined);
  // The critique is markdown and stays as written, so it comes last and says where it starts.
  if (w.critique) lines.push("Everything below is the critique, as written.", "");
  section("Critique", w.critique || gap);
  if (lines.length === 2) lines.push("No private notes on this iteration.", "");
  return lines.join("\n");
}
