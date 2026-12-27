// From the repo root: node --import tsx bench/concepts/ledgerly/render.mjs [decision|rewind|futures]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { launch, closeBrowser } from "../../../src/cli/lib/browser.ts";
import { resolveDep } from "../../../src/paths.ts";

const routes = ["decision", "rewind", "futures"];
const targets = process.argv.length === 2 ? routes : process.argv.slice(2);
if (!targets.every((id) => routes.includes(id))) throw new Error("Choose decision, rewind or futures");

function font(name, family) {
  const path = resolveDep("@fontsource-variable/" + family + "/files/" + family + "-latin-wght-normal.woff2");
  return "@font-face{font-family:" + name + ";font-weight:100 900;src:url(data:font/woff2;base64," +
    readFileSync(path).toString("base64") + ")}";
}

// One 1920 × 1080 canvas, sampled at the output frame rate and downscaled for thin strokes.
const browser = await launch();
try {
  const page = await browser.newPage();
  await page.setContent("<style>" + font("Geist", "geist") + font("Mono", "geist-mono") +
    '</style><canvas width="1920" height="1080"></canvas>');
  await page.evaluate(async () => {
    await Promise.all([document.fonts.load("500 40px Geist"), document.fonts.load("500 40px Mono")]);
  });
  for (const id of targets) {
    async function* frames() {
      for (let frame = 0; frame < 150; frame++) {
        yield Buffer.from(await page.evaluate(paint, id, frame / 30), "base64");
      }
    }
    const enc = spawn(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-y", "-f", "image2pipe", "-framerate", "30", "-vcodec", "mjpeg", "-i", "-",
      "-vf", "scale=1280:720:flags=lanczos:in_color_matrix=bt601:out_color_matrix=bt709:in_range=pc:out_range=tv,format=yuv420p",
      "-colorspace", "bt709", "-color_trc", "bt709", "-color_primaries", "bt709", "-an",
      "-c:v", "libx264", "-threads", "3", "-crf", "16", "-movflags", "+faststart", join(import.meta.dirname, id + ".mp4"),
    ], { stdio: ["pipe", "ignore", "inherit"] });
    const [[code]] = await Promise.all([once(enc, "close"), pipeline(frames(), enc.stdin)]);
    if (code !== 0) throw new Error("FFmpeg failed on " + id);
  }
} finally {
  await closeBrowser(browser);
}

// Each study is a pure function of the seek time in seconds. All positions are in 1280 × 720 units.
function paint(id, time) {
  const canvas = document.querySelector("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const ink = "#16201f";
  const accent = "#00725c";
  const gray = "#5b6461";
  const hair = "#ced4ce";
  const white = "#ffffff";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  const mix = (a, b, amount) => a + (b - a) * amount;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const smooth = (v) => v * v * (3 - 2 * v);
  const phase = (from, to) => clamp((time - from) / (to - from));
  const ease = (from, to) => smooth(phase(from, to));
  const land = (from, to) => 1 - (1 - phase(from, to)) ** 4;

  function type(text, x, y, size, weight = 500, color = ink, align = "left", face = "Geist") {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = weight + " " + size + "px " + face;
    ctx.letterSpacing = (face === "Mono" ? -0.035 : size > 100 ? -0.075 : -0.045) * size + "px";
    ctx.fillText(text, x, y);
  }
  function box(x, y, w, h, radius, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function line(x1, y1, x2, y2, color, width = 2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function circle(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function wash(y, end, a, b) {
    const grad = ctx.createLinearGradient(0, y, 0, end);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    return grad;
  }
  function shadow(y, blur, color) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * 1.5;
    ctx.shadowOffsetY = y * 1.5;
  }
  function camera(z, x = 640, y = 360) {
    ctx.translate(640, 360);
    ctx.scale(z, z);
    ctx.translate(-x, -y);
  }
  // Compress the type as each face turns away. The next face enters on the opposite edge.
  function drum(center, halfStep, offset, draw) {
    if (Math.abs(offset) >= 1) return;
    ctx.save();
    ctx.globalAlpha *= 1 - offset * offset;
    ctx.translate(0, center + offset * halfStep);
    ctx.scale(1, 1 - Math.abs(offset));
    ctx.translate(0, -center);
    draw();
    ctx.restore();
  }
  function wordmark(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -0.24, 1, 0, 0);
    for (let i = 0; i < 3; i++) box(i * 11, -11 - i * 7, 8, 11 + i * 7, 1, ink);
    ctx.restore();
    type("Ledgerly", x + 44, y, 34, 660);
  }
  function pointer(x, y, press) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 - press * 0.13, 1 - press * 0.13);
    const shape = new Path2D("M 0 0 L 9 51 Q 10 54 12 52 L 24 33 L 46 30 Q 49 29 46 27 Z");
    ctx.lineJoin = "round";
    ctx.strokeStyle = white;
    ctx.lineWidth = 7;
    shadow(6, 9, "#16201f44");
    ctx.stroke(shape);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = ink;
    ctx.fill(shape);
    ctx.restore();
  }

  ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
  ctx.save();
  ctx.lineCap = "round";
  box(0, 0, 1280, 720, 0, wash(0, 720, "#fafaf7", "#efefe9"));
  if (id === "decision") {
    const drag = ease(1, 3.3);
    const press = ease(0.82, 0.96) - ease(3.35, 3.5);
    const leave = phase(3.6, 4.35);
    const focus = ease(0.4, 2.2) - ease(3.2, 4.7);
    camera(0.965 + 0.035 * land(0, 0.9) + 0.06 * focus, 640 + 28 * (2 * drag - 1) * focus, 360 + 12 * focus);

    // Track the thumb, then pull back to leave a clean read of the new forecast.
    ctx.save();
    shadow(20, 50, "#2336251a");
    box(104, 78, 1072, 564, 48, "#dce0db");
    shadow(3, 5, "#27322013");
    box(105, 78, 1070, 561, 47, white);
    ctx.restore();
    type("Runway forecast", 173, 176, 44, 510);
    wordmark(924, 170);

    // Let the units wheel turn as the slider crosses each detent.
    const n = drag * 5;
    const index = Math.floor(n);
    const roll = smooth(clamp((n - index - 0.24) / 0.52));
    type("1", 157, 385, 230, 510);
    for (let k = 0; k < 2; k++) {
      drum(303, 98, k - roll, () => type(String(4 + index + k), 242, 385, 230, 510));
    }
    type("months", 394, 381, 70, 470);
    const bottom = 380;
    const left = 749;
    const right = 1087;
    const end = mix(985, right, drag);
    for (let i = 0; i < 4; i++) line(left, bottom - i * 44, right, bottom - i * 44, "#edefeb");
    ctx.beginPath();
    ctx.moveTo(left, bottom - 146);
    ctx.bezierCurveTo(left + 79, bottom - 128, left + 79, bottom - 117, left + 127, bottom - 97 - drag * 13);
    ctx.bezierCurveTo(left + 162, bottom - 84 - drag * 13, end - 72, bottom - 33, end, bottom);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.lineTo(left, bottom);
    ctx.fillStyle = wash(bottom - 140, bottom, "#32ac8b30", "#32ac8b06");
    ctx.fill();
    circle(end, bottom, 16, white);
    circle(end, bottom, 11, accent);

    line(174, 441, 1106, 441, "#e4e6e2");
    type("Hire in", 172, 552, 42, 500);
    box(353, 481, 758, 112, 31, wash(481, 499, "#e6e9e5", "#f0f2ee"));
    const handle = 427 + 122 * n;
    const top = 489 + press * 3;
    const labels = (color) => months.forEach((month, i) => type(month, 427 + 122 * i, 551, 40, 535, color, "center"));
    labels(gray);
    ctx.save();
    shadow(5 - 2 * press, 9 - 5 * press, "#0646304d");
    box(handle - 66, top, 132, 98, 25, "#005844");
    ctx.shadowColor = "transparent";
    box(handle - 66, top, 132, 94, 25, wash(top, top + 94, "#06806a", accent));
    // Reveal the same fixed type through the moving thumb, even between two months.
    ctx.clip();
    labels(white);
    ctx.restore();
    const enter = 1 - land(0.04, 0.66);
    pointer(handle + 44 + 190 * enter + 238 * leave, 562 + 240 * enter ** 2 + 196 * leave ** 2 + 3 * press, press);
  }
  if (id === "rewind") {
    const wide = ease(1.25, 2.45);
    const reverse = ease(2.35, 3.5);
    const drift = 1 + 0.045 * ease(0, 1.4) + 0.035 * land(3.4, 5);
    const at = (m) => 640 + mix((m - 16.5) * 155, (m - 9.5) * 50, wide) * drift;
    const endpoint = 19 - reverse * 5;
    type("Projected runway", 84, 109, 61, 510);
    wordmark(1013, 99);

    // Keep an unchanging horizon while the lens pulls out from the five hatched months.
    const top = 367, bottom = 489;
    const swap = ease(1.38, 2.08);
    drum(248, 81, -swap, () => type("+5 months", 640, 308, 170, 525, ink, "center"));
    drum(248, 81, 1 - swap, () => {
      type("Hire in", 289, 308, 160, 485);
      const current = endpoint - 14;
      const offset = Math.floor(current);
      const fraction = smooth(current - offset);
      for (let k = 0; k < 2; k++) {
        drum(248, 82, k - fraction, () => type(months[offset + k], 728, 308, 160, 565, accent));
      }
    });

    const fourteen = at(14);
    const right = at(endpoint);
    ctx.fillStyle = ink;
    ctx.fillRect(at(0), top, fourteen - at(0), bottom - top);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fourteen, top, right - fourteen, bottom - top);
    ctx.clip();
    ctx.fillStyle = "#b2f3d9";
    ctx.fillRect(fourteen, top, right - fourteen, bottom - top);
    for (let x = fourteen; x < right + 136; x += 14) line(x, top, x - 122, bottom, "#46b390", 3);
    ctx.restore();
    for (let i = 0; i <= 23 * 4; i++) {
      const x = at(i / 4);
      const h = i % 4 === 0 ? 32 : i % 2 === 0 ? 18 : 10;
      line(x, bottom, x, bottom - h, i / 4 < 14 ? "#fbfcf8" : ink, i % 4 === 0 ? 3 : 1.5);
    }
    line(at(0), bottom, at(23), bottom, ink, 2);
    line(fourteen, top - 8, fourteen, bottom + 26, ink, 4);
    line(right, top - 15, right, bottom + 26, accent, 5);
    circle(right, top - 15, 8, accent);
    if (wide > 0) {
      ctx.globalAlpha = ease(2.28, 2.45);
      type("Today", at(0), 570, 46, 490, gray, "center");
      ctx.globalAlpha = 1;
    }
    const size = mix(76, 52, wide);
    ctx.globalAlpha = 1 - ease(2.29, 2.6);
    type("14 mo", fourteen, 528 + size * 0.8, size, 525, ink, "center", "Mono");
    ctx.globalAlpha = 1;
    type(Math.round(endpoint) + " mo", right, 528 + size * 0.8, size, 550, accent, "center", "Mono");
  }
  if (id === "futures") {
    const click = ease(2.94, 3.08) - ease(3.12, 3.3);
    const select = land(3.04, 3.43);
    const merge = ease(3.16, 4.12);
    camera(0.965 + 0.035 * land(0, 2.5) + 0.022 * merge);
    type("Runway forecast", 84, 105, 42, 520);
    wordmark(1013, 99);

    // Both traces use the same starting balance and x axis. Delay the inflection for a June hire.
    const bottom = 529;
    const at = (m) => 124 + 50 * m;
    for (let i = 0; i <= 19; i++) {
      if (i % 3 === 0) line(at(i), 199, at(i), bottom, "#dee2dc", 1.5);
      line(at(i), bottom, at(i), bottom + (i % 3 ? 5 : 11), "#818984", 2);
    }
    line(at(0), bottom, at(19), bottom, "#818984", 2);
    type("Today", at(0), 598, 40, 510, gray, "center");

    for (const later of [true, false]) {
      const color = later ? accent : ink;
      const shape = later ? 1 : merge;
      const duration = 14 + shape * 5;
      const progress = later ? ease(0.37, 1.91) : ease(0.01, 1.38);
      const points = [];
      for (let i = 0; i <= 100; i++) {
        const f = i * progress / 100;
        const m = f * duration;
        const balance = f + shape * (Math.max(0, m - 5) / (duration - 5) - f) * 0.72;
        points.push([at(m), 207 + 322 * balance - Math.sin(f * Math.PI * 4) * 4]);
      }
      const [x, y] = points.at(-1);
      ctx.save();
      ctx.globalAlpha = later ? 1 : 1 - merge;
      ctx.beginPath();
      for (const [px, py] of points) ctx.lineTo(px, py);
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      if (!later) ctx.setLineDash([12, 14]);
      ctx.stroke();
      if (later) {
        ctx.lineTo(x, bottom);
        ctx.lineTo(at(0), bottom);
        ctx.fillStyle = wash(225, bottom, "#49cba238", "#49cba204");
        ctx.fill();
      }
      circle(x, y, 17, white);
      circle(x, y, 11, color);
      ctx.restore();

      const enter = later ? land(1.63, 2.08) : land(1.08, 1.53);
      ctx.save();
      ctx.globalAlpha = enter * (later ? 1 : (1 - ease(3.14, 3.55)));
      ctx.translate(at(later ? 19 : 14), (1 - enter) * 23);
      type((later ? "19" : "14") + " mo", 0, 605, 57, 580, color, "center", "Mono");
      ctx.translate(0, 238);
      const scale = later ? 1 - click * 0.065 : 1;
      ctx.scale(scale, scale);
      line(0, 35, 0, 264, later ? "#00725c66" : "#1d332a66");
      shadow(6, 12, "#1a372210");
      box(-117, -44, 234, 88, 44, later ? accent : hair);
      ctx.shadowColor = "transparent";
      box(-114, -41, 228, 82, 41, white);
      if (later) {
        ctx.save();
        ctx.globalAlpha *= select;
        box(-115, -42, 230, 84, 42, accent);
        ctx.restore();
      }
      const fg = later && select > 0.4 ? white : color;
      if (later && select > 0.4) {
        line(-86, 0, -79, 7, white, 4);
        line(-79, 7, -65, -8, white, 4);
      } else {
        circle(-78, 0, 12, color);
        circle(-78, 0, 9, white);
      }
      type(later ? "Jun hire" : "Jan hire", 17, 14, 39, 555, fg, "center");
      ctx.restore();
    }
    circle(at(0), 207, 11, ink);
    const enter = 1 - land(2.52, 2.86);
    const leave = phase(3.27, 3.9);
    pointer(at(19) + 21 + 253 * enter + 262 * leave, 265 + 196 * enter ** 2 + 171 * leave ** 2, click);
  }
  ctx.restore();
  return canvas.toDataURL("image/jpeg", 0.985).split(",")[1];
}
