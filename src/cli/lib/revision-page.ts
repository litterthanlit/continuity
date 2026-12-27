import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { depDir, resolveDep } from "../../paths.js";

type Kind = "picture" | "audio" | "copy" | "timing";
type Interval = { scene: string; before: number; after: number };
type Comparison = {
  title: string; aspect: string; fps: number; frames: number;
  hasPin?: boolean;
  baseline: string; candidate: string;
  ranges: (Interval & { kind: Kind; count: number })[];
  changes: (Interval & { framesBefore: number; framesAfter: number; dependencies: string[]; copyKeys?: string[] })[];
  checks: { kind: Kind; scene: string; ok: boolean; detail: string; firstMismatch?: number }[];
};

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const icon = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const lock = icon("M6 10h12v10H6z M8 10V7a4 4 0 1 1 8 0v3 M12 14v2");
const arrow = icon("M5 12h14 M13 6l6 6-6 6");
const sides = ["before", "after"] as const;
const labels = { before: "Before", after: "After" };

/** Compile the visible technical fields only. No raw plan, notes, decision
 * history, paths or reviewer data are serialized into this portable page. */
export function revisionPage(input: Comparison): string {
  const { fps, frames, ranges, changes, checks } = input;
  if (![fps, frames].every(n => Number.isSafeInteger(n) && n > 0) || !["16:9", "9:16", "1:1", "4:5"].includes(input.aspect))
    throw Error("Invalid revision timebase or aspect.");
  for (const clip of [input.baseline, input.candidate]) {
    if (!/^data:video\/mp4;base64,[a-zA-Z0-9+/]+={0,2}$/.test(clip)) throw Error("Revision comparison needs two embedded MP4s.");
  }
  const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"), "base64");
  const license = readFileSync(join(depDir("@fontsource-variable/geist"), "LICENSE"), "utf8");
  const hash = createHash("sha256").update(script).digest("base64");
  const title = esc(input.title);
  const seconds = (n: number) => +(n / fps).toFixed(3) + "s";
  const position = (from: number, n: number) => {
    if (!(Number.isSafeInteger(from) && Number.isSafeInteger(n) && from >= 0 && n > 0 && from + n <= frames))
      throw Error("Range exceeds the comparison.");
    return `left:${100 * from / frames}%;width:${100 * n / frames}%`;
  };
  const jumps = ({ before, after }: Interval) => {
    const button = (n: number, label: string) =>
      `<button data-frame="${Number(n)}" title="Go to frame ${Number(n)}">${label}${seconds(n)}</button>`;
    return before === after ? button(before, "At ") : button(before, "Before ") + button(after, "After ");
  };

  const protectedRanges = ranges.map((r, i) => {
    const result = checks[i];
    if (result && (result.scene !== r.scene || result.kind !== r.kind)) throw Error("Mismatched revision evidence.");
    const mismatch = result?.firstMismatch;
    if (mismatch !== undefined && (!Number.isSafeInteger(mismatch) || mismatch < 0 || mismatch >= frames))
      throw Error("Mismatch outside the film.");
    const afterCount = r.kind === "copy" ? changes.find(c => c.scene === r.scene)?.framesAfter ?? r.count : r.count;
    return { ...r, result, afterCount, failed: !result?.ok };
  });
  if (ranges.length < checks.length) throw Error("Unexpected revision evidence.");
  const fail = protectedRanges.some(r => r.failed);
  const evidence = protectedRanges.map(r => {
    const { result, failed } = r;
    const at = result?.firstMismatch;
    const mismatch = failed && at !== undefined ? `<button class="warning" data-frame="${at}">Inspect frame ${at}</button>` : "";
    const status = failed ? (result ? "Changed" : "Unchecked") : "Matched";
    return `<li>
      <div class="item"><strong>${esc(r.scene)}</strong>${esc(r.kind)} · ${r.kind === "copy" ? "All text" : r.count + " frames"}
        <span class="status ${failed ? "warning" : ""}">${status}</span>
      </div>
      <div class="jump">${jumps(r)}${mismatch}</div>
      ${result ? `<p>${esc(result.detail)}</p>` : ""}
    </li>`;
  }).join("");
  const edits = changes.map(c => {
    const delta = c.framesAfter - c.framesBefore;
    if (!delta && c.before === c.after && !c.copyKeys?.length) return "";
    const effect = delta ? `${seconds(c.framesBefore)} ${arrow} ${seconds(c.framesAfter)}`
      : c.before !== c.after ? "Moved" : "Copy";
    return `<li><div class="item"><strong>${esc(c.scene)}</strong>${effect}
      ${delta ? `<span class="delta">${delta > 0 ? "+" : "−"}${seconds(Math.abs(delta))}</span>` : ""}
      ${c.copyKeys?.length && (delta || c.before !== c.after) ? " · Copy" : ""}</div>
      <div class="jump">${jumps(c)}</div></li>`;
  }).join("");

  const tracks = sides.map(side => {
    const pieces = changes.map(c => {
      const n = side === "before" ? c.framesBefore : c.framesAfter;
      const edited = c.framesBefore !== c.framesAfter || c.copyKeys?.length || c.before !== c.after;
      return `<span class="piece ${edited ? "edit" : ""}" style="${position(c[side], n)}"><b>${esc(c.scene)}</b></span>`;
    }).join("");
    const named = new Set(changes.map(c => c.scene));
    const bands = protectedRanges.map(r => {
      const name = named.has(r.scene) ? "" : `<b>${esc(r.scene)}</b>`;
      named.add(r.scene);
      return `<i class="${r.failed ? "warning" : ""} ${r.kind === "copy" ? "text" : ""}"
        style="${position(r[side], side === "before" ? r.count : r.afterCount)}">${name}</i>`;
    }).join("");
    return `<div class="track ${side}"><span>${labels[side]}</span><div>${pieces}${bands}</div></div>`;
  }).join("");

  const films = sides.map(side => `<figure class="${side}">
    <figcaption>${labels[side]}
      <button class="listen" aria-label="Listen to ${side}" aria-pressed="false">
        ${icon("M4 9v6h4l5 4V5L8 9z M17 9q3 3 0 6 M20 6q6 6 0 12")}<span>Listen</span>
      </button>
    </figcaption>
    <video muted playsinline preload="auto" aria-label="${labels[side]}" src="${side === "before" ? input.baseline : input.candidate}"></video>
  </figure>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; media-src data:; base-uri 'none'; form-action 'none'">
<title>${title} · Revision review</title>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}${styles}</style></head>
<body data-frames="${frames}" data-fps="${fps}" style="--ratio:${input.aspect.replace(":", "/")}"><main>
<header>
  <div class="brand"><svg aria-hidden="true" viewBox="0 0 30 28"><path fill="currentColor" d="M0 25 8 3h7L7 25zM11 25l8-22h7l-8 22z"/><circle fill="currentColor" cx="26" cy="21.5" r="3.5"/></svg>Continuity</div>
  <small>Revision review · ${input.hasPin ? "Owner pin applied" : "Proposal"}</small>
</header>
<section class="heading">
  <h1>${title}</h1>
  <div class="meta">${input.aspect} &nbsp;·&nbsp; ${fps} fps &nbsp;·&nbsp; ${seconds(frames)}</div>
  <div class="views" role="group" aria-label="Film view">
    <button aria-pressed="true">Compare</button><button aria-pressed="false">Before</button><button aria-pressed="false">After</button>
  </div>
  <button id="swap" aria-label="Swap film order" title="Swap film order" aria-pressed="false">${icon("M4 8h16l-4-4 M20 16H4l4 4")}</button>
</section>
<div id="films">${films}</div>
<p id="error" role="alert" hidden>Couldn’t play both films. Open this page in a browser with MP4 support.</p>
<nav aria-label="Shared playback">
  <button id="play" aria-label="Play" title="Play or pause (space)" disabled><svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="M5 3l12 7-12 7Z"/><path d="M4 3h4v14H4ZM12 3h4v14h-4Z"/></svg></button>
  <button id="prev" title="Previous frame (←)" aria-label="Previous frame">${icon("M5 5v14 M18 6l-9 6 9 6z")}</button>
  <button id="next" title="Next frame (→)" aria-label="Next frame">${icon("M19 5v14 M6 6l9 6-9 6z")}</button>
  <time>00:00:00</time><span id="frame"></span>
  <div class="key"><b>Locked</b><b>Edited</b>${fail ? '<b class="warning">Check</b>' : ""}</div>
</nav>
<div id="timeline">
  ${tracks}
  <div class="scrub"><div id="cursor"></div>
    <input type="range" min="0" max="${frames - 1}" step="1" value="0" aria-label="Shared frame">
  </div>
</div>
<div class="data">
  <section><h2>${lock}Protected intervals</h2><ul>${evidence}</ul></section>
  <section><h2>${icon("M4 7h16 M4 17h16 M7 4v6 M17 14v6")}Edit points</h2><ul>${edits || "<li>No planned timing or copy edits.</li>"}</ul></section>
</div>
<footer>${frames} frames · ${fps} fps &nbsp; / &nbsp; Space to play · ← → to step</footer>
</main><pre hidden>${esc(license)}</pre><script>${script}</script></body></html>`;
}

const styles = `
*{box-sizing:border-box}
:root{color-scheme:dark;--base:#141413;--line:#393937;--ink:#f7f5ef;--soft:#bebdb8;--edit:#ff825f;--safe:#87d4bb;--alert:#ffbb56}
body{margin:0;background:var(--base);color:var(--ink);font:15px/1.4 Geist,system-ui,sans-serif;letter-spacing:-.015em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{width:min(92%,1600px);margin:auto}
[hidden]{display:none!important}
h1,h2,p,figure,ul{margin:0}
header,.brand,.heading,.views,nav,figcaption,.key,h2,.item,.jump{display:flex;align-items:center}
header{height:60px;border-bottom:1px solid var(--line);justify-content:space-between}
.brand{font-size:21px;font-weight:600;letter-spacing:-.05em;gap:7px}
.brand svg{color:var(--edit);width:25px;height:24px}
small,.meta,#frame,footer,.status{font-size:12px;letter-spacing:.015em;color:var(--soft)}
small{text-transform:uppercase;letter-spacing:.105em;font-size:11px;font-weight:500}
svg{width:20px;height:20px;flex-shrink:0}
button{color:inherit;font:inherit;letter-spacing:inherit;display:inline-flex;align-items:center;justify-content:center;gap:7px;background:none;border:0;border-radius:7px;min-height:38px;min-width:38px;cursor:pointer;padding:0}
button:hover{background:#ffffff0d;color:white}
button:disabled,input:disabled{opacity:.42;cursor:default}
button:focus-visible,.scrub:focus-within{outline:2px solid var(--edit);outline-offset:3px}
.heading{gap:8px;margin:21px 0 7px;flex-wrap:wrap}
h1{font-size:clamp(28px,2.9vw,44px);font-weight:520;letter-spacing:-.055em;line-height:1.15}
.meta{margin:4px auto 0 9px;white-space:nowrap;font-size:14px}
.views{background:#20201e;border:1px solid var(--line);border-radius:8px;padding:3px}
.views button{padding:0 16px;font-size:14px;color:var(--soft);min-height:33px;border-radius:5px;white-space:nowrap}
.views button[aria-pressed=true]{color:var(--ink);background:#42423f}
#swap[aria-pressed=true]{color:var(--edit)}
#films,.data{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
#films{--height:clamp(255px,100svh - 405px,800px);width:min(100%,2 * var(--height) * var(--ratio) + 16px);margin:auto}
#films.solo{display:block;width:min(100%,var(--height) * var(--ratio))}
.swapped .after{order:-1}
figcaption{font-size:15px;font-weight:520;justify-content:space-between;height:43px}
.listen{font-size:13px;font-weight:400;padding:0 9px;gap:6px;margin-right:-7px;color:var(--soft)}
.listen svg,h2 svg{width:17px;height:17px}
.listen[aria-pressed=true]{color:var(--edit)}
video{width:100%;display:block;aspect-ratio:var(--ratio);object-fit:contain;background:#070707;border-radius:8px;cursor:pointer}
nav{margin:22px 0 18px;font-size:14px;gap:4px}
#play{background:var(--ink);color:var(--base);border-radius:50%;width:42px;height:42px;margin-right:6px}
#play:hover{background:var(--edit)}
#play.playing path:first-child,#play:not(.playing) path+path{display:none}
time{font-size:18px;font-weight:500;margin:0 10px 0 9px;letter-spacing:-.02em}
.key{margin-left:auto;gap:20px;color:var(--soft);font-size:13px}
.key b{font-weight:400;display:flex;align-items:center;gap:8px}
.key b::before{content:"";width:9px;height:9px;border-radius:2px;background:var(--safe)}
.key b:nth-child(2)::before{background:var(--edit)}
.key .warning::before{background:var(--alert)}
#timeline{position:relative;display:flex;flex-direction:column;gap:4px;--margin:66px}
.track{display:grid;grid-template-columns:var(--margin) minmax(0,1fr);align-items:center;color:var(--soft);font-size:13px}
.track>div{height:32px;position:relative;border-radius:5px;overflow:hidden;background:#2c2c2a}
.piece,.track i{display:block;position:absolute;top:0;height:100%}
.track b{position:absolute;inset:0;z-index:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-style:normal;font-weight:450;padding:6px 0;text-indent:12px;color:var(--ink)}
.piece{background:#353533;border-left:2px solid var(--base);border-bottom:2px solid #585854}
.piece.edit{background:#53332a;color:#ffcebd;border-bottom-color:var(--edit)}
.track i{background:repeating-linear-gradient(120deg,#1c4037 0 4px,#2d5347 4px 6px);border-bottom:2px solid var(--safe)}
.track i.text{background:none;border:0;border-top:3px solid var(--safe)}
.track i.warning{background:#654421;border-color:var(--alert);z-index:1}
.scrub{position:absolute;inset:0 0 0 var(--margin);z-index:2}
input{position:absolute;inset:0;margin:0;width:100%;height:100%;opacity:0;cursor:ew-resize}
#cursor{position:absolute;width:2px;top:-5px;bottom:-4px;left:0;background:var(--ink);box-shadow:0 0 4px #0006;transform:translateX(-1px)}
#cursor:before{content:"";position:absolute;top:-3px;left:-4px;border:5px solid transparent;border-top:7px solid var(--ink)}
.data{gap:5%;margin-top:30px}
h2{gap:8px;font-size:18px;font-weight:510;letter-spacing:-.03em;padding-bottom:13px}
h2 svg{color:var(--safe)}
section+section h2 svg,.delta{color:var(--edit)}
ul{padding:0;list-style:none}
li{display:flex;align-items:center;gap:4px 14px;flex-wrap:wrap;border-top:1px solid var(--line);padding:9px 0}
.item,.jump{gap:8px;flex-wrap:wrap}
.item{font-size:14px;color:var(--soft)}
.item svg{height:15px;width:15px}
strong{font-weight:540;color:var(--ink);margin-right:4px}
.status{color:var(--safe);letter-spacing:0;font-size:13px}
.delta{font-size:13px}
.jump{margin-left:auto}
[data-frame]{font-size:13px;border:1px solid var(--line);min-height:34px;padding:0 10px;border-radius:6px}
p{font-size:13px;color:var(--soft);width:100%;margin-bottom:5px}
#error,.warning{color:var(--alert)}
footer{margin:28px 0 35px;border-top:1px solid var(--line);padding-top:15px}
@media(max-width:850px){
  .data{display:block}.data section+section{margin-top:22px}
  .heading{display:grid;grid-template-columns:1fr auto;gap:10px}
  .views{justify-self:start;grid-row:2;grid-column:1/-1}
  .meta{margin:0;justify-self:end}
  #swap{justify-self:end;grid-row:2;grid-column:2}
}
@media(max-width:640px){
  main{width:92%}header{height:49px}.brand{font-size:18px}.brand svg{width:21px}
  .heading{margin:15px 0 2px}.meta{font-size:12px}
  #films,#films.solo{gap:9px;width:min(100%,max(140px,30svh) * var(--ratio));grid-template-columns:minmax(0,1fr)}
  #films.solo{width:min(100%,60svh * var(--ratio))}
  figcaption{height:36px;font-size:14px}
  nav{margin:14px 0 15px;flex-wrap:wrap;justify-content:flex-start}
  time{font-size:16px;margin:0 4px}
  .key{width:100%;margin:6px 0 0 55px;gap:12px;font-size:12px}
  #timeline{--margin:54px}.track b{text-indent:5px;font-size:12px}
  .data{margin-top:24px}
}
@media(max-width:390px){.views button{padding:0 10px}.jump{margin-left:0}small{font-size:10px}#frame{font-size:11px}}
`;

const script = `
"use strict";
const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)];
const fps = Number(document.body.dataset.fps), frames = Number(document.body.dataset.frames);
const videos = all("video"), [leader, other] = videos;
const cards = all("figure"), views = all(".views button"), listen = all(".listen");
const play = $("#play"), seek = $("input");
let frame = 0, tick = 0, attempt = 0;

function audio(selected){
  videos.forEach(v => v.muted = true);
  if (selected) selected.muted = false;
  listen.forEach((b,i) => {
    b.setAttribute("aria-pressed", !videos[i].muted);
    b.querySelector("span").textContent = videos[i].muted ? "Listen" : "Mute";
  });
}
listen.forEach((b,i) => b.onclick = () => audio(videos[i].muted ? videos[i] : null));
views.forEach((b,i) => b.onclick = () => {
  cards.forEach((c,j) => c.hidden = i !== 0 && i !== j + 1);
  views.forEach(v => v.setAttribute("aria-pressed", v === b));
  $("#films").classList.toggle("solo", !!i);
  if (i && videos.some(v => !v.muted)) audio(videos[i-1]);
});
$("#swap").onclick = () => {
  views[0].click();
  $("#swap").setAttribute("aria-pressed", document.body.classList.toggle("swapped"));
};
function paint(n){
  frame = Math.min(frames-1,Math.max(0,n));
  seek.value = frame;
  seek.setAttribute("aria-valuetext", "Frame " + frame);
  $("#cursor").style.left = (100 * frame / frames) + "%";
  const tc = [Math.floor(frame/fps/60),Math.floor(frame/fps)%60,frame%fps];
  $("time").textContent = tc.map(x => String(x).padStart(2,"0")).join(":");
  $("#frame").textContent = "Frame " + frame;
}
function pause(){
  attempt++;
  cancelAnimationFrame(tick);
  videos.forEach(v => v.pause());
  play.classList.remove("playing");
  play.setAttribute("aria-label","Play");
}
function jump(n){
  pause();
  paint(n);
  // Seek inside the requested frame, clear of rounding at either boundary.
  videos.forEach(v => v.currentTime = (frame+0.5)/fps);
}
function advance(){
  paint(Math.floor(leader.currentTime * fps));
  if (leader.paused) return;
  if (!other.seeking && Math.abs(leader.currentTime-other.currentTime) > 1.5/fps)
    other.currentTime = leader.currentTime;
  tick = requestAnimationFrame(advance);
}
function error(){
  pause();
  $("#error").hidden = false;
}
play.onclick = () => {
  if (!leader.paused) return jump(Math.floor(leader.currentTime*fps));
  if (frame === frames-1) jump(0);
  const started = ++attempt;
  Promise.all(videos.map(v => v.play())).catch(() => { if (attempt === started) error(); });
  play.classList.add("playing");
  play.setAttribute("aria-label","Pause");
  advance();
};
$("#prev").onclick = () => jump(frame-1);
$("#next").onclick = () => jump(frame+1);
seek.oninput = () => jump(Number(seek.value));
all("[data-frame]").forEach(b => b.onclick = () => {
  jump(Number(b.dataset.frame));
  if ($("#films").getBoundingClientRect().top < 0) $("#films").scrollIntoView();
});
document.onkeydown = e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.matches("input") || play.disabled) return;
  if (e.key === "ArrowLeft") jump(frame-1);
  else if (e.key === "ArrowRight") jump(frame+1);
  else if (e.key === " " && !e.target.matches("button")) play.click();
  else return;
  e.preventDefault();
};
function ready(){
  const failed = videos.some(v=>v.error);
  const disabled = failed || !videos.every(v => Number.isFinite(v.duration));
  if (failed) error();
  all("button,input").forEach(el => el.disabled = disabled);
}
leader.onended = () => jump(frames-1);
videos.forEach(v => {
  v.onclick = () => play.click();
  v.onloadedmetadata = v.onerror = ready;
});
paint(0);
ready();
`;
