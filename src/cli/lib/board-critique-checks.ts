import { join } from "node:path";
import { poseFontSize } from "../../board/draw.js";
import { readTime } from "../../motion/tokens.js";
import { campaignFrame } from "../../spec/campaign.js";
import { ASPECTS } from "../../spec/storyboard.js";
import type { BoardArtifact } from "./board-artifact.js";
import type { PanelPicture } from "./board-page.js";

export interface BoardDiagnostic {
  panel: string;
  frame: number;
  rule: string;
  severity: "blocker" | "warning";
  message: string;
}

/** Cite only frames actually shown. A missing picture is reported at the start of the shot. */
export function pictureFrames(p: PanelPicture) {
  return p.images.length ? p.images.map((_, i) => p.builtFrame ?? p.poses[i].frame) : [p.from];
}

/** Numeric observations to challenge on the sheet. None of these can supply a critic's judgment. */
export async function inspectBoard(a: BoardArtifact) {
  const { aspect, fps, seconds } = a.view.board;
  const { width, height } = ASPECTS[aspect];
  const safe =
    seconds || aspect === "9:16"
      ? campaignFrame(aspect)
      : { left: width * 0.05, top: height * 0.05, right: width * 0.95, bottom: height * 0.95 };
  const diagnostics: BoardDiagnostic[] = [];
  const { default: sharp } = await import("sharp");
  for (const p of a.panels) {
    const frames = pictureFrames(p);
    const add = (frame: number, rule: string, message: string, severity: BoardDiagnostic["severity"] = "warning") =>
      diagnostics.push({ panel: p.id, frame, rule, severity, message });

    if (!p.images.length || p.picture === "Rough position") {
      add(frames[0], "picture", "Draw the composition for " + aspect + " or capture the built shot.", "blocker");
      continue;
    }
    const flat: number[] = [];
    for (const [i, image] of p.images.entries()) {
      // Inspect a small composite, including transparent art. A deliberate hold can
      // start black, but a sequence of solid swatches cannot show a composition.
      const { data, info } = await sharp(join(a.dir, image))
        .flatten()
        .resize(160, 160, { fit: "inside" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (data.every((value, i) => value === data[i % info.channels])) flat.push(frames[i]);
    }
    if (flat.length === frames.length) {
      add(flat[0], "blank", "Every picture is flat. Show a readable pose or illustrate the intended hold.", "blocker");
      continue;
    }
    for (const frame of flat) add(frame, "hold", "Solid frame. Check that the hold is intentional.");

    if (p.camera && p.camera.move !== "hold" && frames.length < 2)
      add(frames[0], "motion", "A single picture cannot show this camera move. Check both ends in a pilot.");
    for (const cue of p.sound)
      if (cue.frame < p.from || cue.frame > p.to) add(cue.frame, "cue", "This sound cue falls outside its panel. Check the join.");
    // Built captures supersede rough anchors, which can differ from the real composition.
    if (p.picture === "Built frame") continue;
    if (p.focus && !p.poses.some((f) => f.sketch || Object.hasOwn(f.items, p.focus!)))
      add(frames[0], "focus", "The stated focus " + p.focus + " is absent from every pose. Show it or change the focus.");

    for (const [i, pose] of p.poses.entries()) {
      if (pose.frame < p.from || pose.frame > p.to)
        add(pose.frame, "timing", "This pose crosses a panel boundary. Retime it before review.", "blocker");
      const small: string[] = [],
        outside: string[] = [];
      for (const [
        id,
        {
          box: [x, y, w, h],
          role,
          copy,
        },
      ] of Object.entries(pose.items)) {
        if (!copy?.trim()) continue;
        if (
          (x * width) / 100 < safe.left ||
          (y * height) / 100 < safe.top ||
          ((x + w) * width) / 100 > safe.right ||
          ((y + h) * height) / 100 > safe.bottom
        )
          outside.push(id);
        const pill = role === "cta";
        const font = poseFontSize(copy, (w * width) / 100, (h * height) / 100, pill);
        if ((font * 390) / width < 12) small.push(id);

        if (p.poses[i - 1]?.items[id]?.copy === copy) continue;
        const change = p.poses.slice(i + 1).find((f) => f.items[id]?.copy !== copy);
        // Best case, allowing a hold before the first and after the last pose.
        const available = ((change?.frame ?? p.to + 1) - (i ? pose.frame : p.from)) / fps;
        const needed = readTime(Array.from(copy).length);
        if (available < needed)
          add(
            pose.frame,
            "read-time",
            id + " has about " + available.toFixed(2) + "s. Try a " + needed.toFixed(2) + "s hold or shorter copy.",
          );
      }
      if (outside.length) add(pose.frame, "safe", "Copy boxes cross the safe area (" + outside.join(", ") + "). Check the crop.");
      if (small.length)
        add(pose.frame, "phone", "Estimated below 12px at phone width (" + small.join(", ") + "). Check the text at 390px.");
    }
  }
  return diagnostics;
}
