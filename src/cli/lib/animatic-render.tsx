/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { drawItem, drawSketch } from "../../board/draw.js";
import { buildProject } from "../../build/build.js";
import { Stage, type SceneDefinition } from "../../index.js";
import { paintOrder, plane, type Box, type ResolvedPanel } from "../../spec/board.js";
import { formatFindings } from "../../spec/findings.js";
import { ASPECTS } from "../../spec/storyboard.js";
import { draftStoryboard, type AnimaticPlan } from "./animatic-plan.js";
import { boardArt, type BoardArtifact } from "./board-artifact.js";
import { serveDir, withBrowser } from "./browser.js";
import { ffmpeg, probe } from "./ffmpeg.js";

function layers(p: ResolvedPanel) {
  return p.poses.map((pose, i) => {
    const group = p.shot + "-" + i + "-";
    const items = paintOrder(pose).map(([id, item], j) => ({ id, item, key: group + j }));
    if (pose.sketch) items.unshift({ id: "", key: group + "art", item: { draw: pose.sketch, box: [0, 0, 100, 100] } });
    return { frame: pose.frame, items };
  });
}

/** Animate the drawings themselves, including off-screen crops. Keep the two
 * authored copies legible by swapping them near arrival, never stretching
 * a page-sized screenshot. Times are integer delivery frames. */
export function poseAt(p: ResolvedPanel, n: number, fps: number) {
  const poses = layers(p);
  const a = poses.findLast((x) => x.frame <= n) ?? poses[0];
  const b = poses.find((x) => x.frame > n) ?? a;
  if (!a) return [{ key: p.shot + "-missing", transform: "", opacity: 1, zIndex: 0 }];
  const u = a === b ? 0 : (n - a.frame) / (b.frame - a.frame);
  const progress = u * u * (3 - 2 * u);
  const swap = a === b ? 0 : Math.max(0, 1 - (b.frame - n) / Math.min(b.frame - a.frame, Math.ceil(fps * 0.15)));
  const result = [];
  for (const [j, layer] of [...a.items, ...(a === b ? [] : b.items)].entries()) {
    const { id, key, item } = layer;
    const incoming = j >= a.items.length;
    const other = (incoming ? a : b).items.find((it) => it.id === id)?.item;
    const [x, y, w, h] = item.box;
    const t = incoming ? 1 - progress : progress;
    const [left, top, width, height] = item.box.map((v, k) => v + ((other?.box[k] ?? v) - v) * t) as Box;
    const sx = width / w,
      sy = height / h;
    // Both sides of a text/art swap follow the destination's curve. Offset
    // its midpoint in frame units even when the object also changes size.
    const [dx, dy] = (other && (incoming ? item : other).bend) ?? [0, 0];
    const arc = 4 * progress * (1 - progress);
    const transform = "translate(" + (left + arc * dx - x * sx) + "%," + (top + arc * dy - y * sy) + "%) scale(" + sx + "," + sy + ")";
    // Never crossfade a layer with itself. Double compositing causes a
    // brightness dip even where the pose is stationary.
    const same = other && item.copy === other.copy && item.draw === other.draw;
    const blend = same ? 0 : other ? swap : progress;
    const opacity = incoming ? blend : 1 - blend;
    // Keep the full authored range above the sketch. Fractional depth avoids
    // moving one ordinal step ahead of another until their paths cross.
    const depth = plane(item) + ((other ? plane(other) : plane(item)) - plane(item)) * t;
    const zIndex = id ? 1 + Math.round((depth + 1000) * 1000) : 0;
    if (opacity > 0) result.push({ key, transform, opacity, zIndex });
  }
  return result;
}

function standIns(a: BoardArtifact, plan: AnimaticPlan) {
  const size = ASPECTS[plan.aspect];
  const art = (name: string) => boardArt(a.slug, name);
  const draft = new Map<string, SceneDefinition>();
  for (const s of plan.shots) {
    if (s.source === "built" || draft.has(s.scene)) continue;
    const panels = a.panels.filter((p) => p.scene === s.scene);
    draft.set(s.scene, {
      view: () => (
        <Stage bg="solid">
          {panels.map((p) =>
            p.poses.length ? (
              layers(p).map((pose) =>
                pose.items.map(({ id, key, item }) => (
                  <div data-anim-layer={key} style={{ position: "absolute", inset: 0, transformOrigin: "0 0", display: "none" }}>
                    {id ? drawItem(id, item, size, art) : drawSketch(art(item.draw!))}
                  </div>
                )),
              )
            ) : (
              <div
                data-anim-layer={p.shot + "-missing"}
                style={{ position: "absolute", inset: "8%", display: "none", border: "3px dashed currentColor" }}
              >
                <div style={{ position: "absolute", top: "45%", width: "100%", textAlign: "center", fontSize: 44 }}>
                  Missing picture · {p.id}
                </div>
              </div>
            ),
          )}
        </Stage>
      ),
    });
  }
  return draft;
}

const scale = 8 / 15; // 1024 × 576 in landscape. Even dimensions for all delivery shapes.

/** Compose using the engine's seek path, including real scenes between provisional
 * ones and both sides of each overlap. The draft stays outside production builds. */
export async function encodeAnimatic(a: BoardArtifact, plan: AnimaticPlan, dir: string, video: string) {
  const { fps, frames, shots } = plan;
  const scenes = standIns(a, plan);
  const storyboard = draftStoryboard(a.view.storyboard, []);
  const build = await buildProject(a.slug, { outDir: dir, draft: { storyboard, music: a.view.music, scenes } });
  if (!build.ok || !build.timeline) throw Error(formatFindings(build.findings));
  const size = ASPECTS[plan.aspect];
  const file = join(dir, "frames.mjpg");
  const server = await serveDir(dir);
  try {
    await withBrowser(async (browser) => {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.setViewport({ ...size, deviceScaleFactor: 1 });
      await page.goto(server.url, { waitUntil: "load" });
      await page.waitForFunction(() => "__ct" in window, { timeout: 15_000 });
      await page.evaluate(async () => {
        await (window as unknown as { __ct: { ready: Promise<void> } }).__ct.ready;
        await Promise.all(Array.from(document.images, (img) => img.decode()));
      });
      const cdp = await page.createCDPSession();
      const out = openSync(file, "wx");
      try {
        let hold: string | undefined;
        let jpeg: Buffer | undefined;
        for (let n = 0; n < frames; n++) {
          const styles = a.panels.filter((p) => scenes.has(p.scene) && n >= p.from && n <= p.to).flatMap((p) => poseAt(p, n, fps));
          // Never reuse a frame across a real scene, moving join or animated backdrop.
          const key =
            scenes.size === storyboard.scenes.length && shots.every((s) => s.transition === "cut" || s.transition === "end")
              ? JSON.stringify(styles)
              : undefined;
          if (!jpeg || !key || key !== hold) {
            await page.evaluate(
              async (time, layers) => {
                await window.__ct!.seek(time);
                for (const node of document.querySelectorAll<HTMLElement>("[data-anim-layer]")) {
                  const state = layers.find((layer) => layer.key === node.dataset.animLayer);
                  node.style.display = state ? "block" : "none";
                  if (state) {
                    node.style.opacity = String(state.opacity);
                    node.style.transform = state.transform;
                    node.style.zIndex = String(state.zIndex);
                  }
                }
              },
              n / fps,
              styles,
            );
            const { data } = await cdp.send("Page.captureScreenshot", {
              format: "jpeg",
              quality: 94,
              optimizeForSpeed: true,
              clip: { ...size, x: 0, y: 0, scale },
            });
            jpeg = Buffer.from(data, "base64");
            hold = key;
          }
          if (errors.length) throw Error("Animatic frame " + n + " failed: " + errors[0]);
          writeFileSync(out, jpeg);
        }
      } finally {
        closeSync(out);
      }
    });
  } finally {
    await server.close();
  }
  const r = await ffmpeg([
    "-v",
    "error",
    "-nostdin",
    "-f",
    "mjpeg",
    "-framerate",
    String(fps),
    "-i",
    file,
    "-an",
    "-threads",
    "2",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    video,
  ]);
  if (r.code) throw Error("Animatic encode failed: " + r.stderr.slice(-800));
  const actual = await probe(video);
  if (
    actual.frames !== frames ||
    actual.fps !== fps ||
    Math.abs(actual.duration - frames / fps) > 1 / fps ||
    actual.width !== Math.round(size.width * scale) ||
    actual.height !== Math.round(size.height * scale)
  )
    throw Error("Encoded animatic does not match the delivery timeline");
}
