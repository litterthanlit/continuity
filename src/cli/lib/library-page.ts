import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { depDir, resolveDep } from "../../paths.js";

export type LibraryCard = {
  id: string; title: string; category: string; tags: string[];
  source: string; from: number; to: number; fps: number;
  principle: string; why: string; failure: string; applies: string; example: string;
  reviewer: string; rights: string; outcome: "reference" | "rejected"; scope: "studio" | "private"; media: string;
};

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const icon = (path: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const num = (n: number) => String(n).padStart(2, "0");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const timecode = (frame: number, fps: number) =>
  [Math.floor(frame / fps / 60), Math.floor(frame / fps) % 60, frame % fps].map(num).join(":");

// Chrome does not expose audioTracks reliably. Use the MP4 handler type
// for the mute button. Playback starts muted regardless of this hint.
function audioHint(uri: string) {
  const bytes = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
  for (let i = bytes.indexOf("hdlr"); i >= 0; i = bytes.indexOf("hdlr", i + 4))
    if (bytes.toString("ascii", i + 12, i + 16) === "soun") return true;
  return false;
}

function entry(card: LibraryCard, index: number) {
  const { from, to, fps, media } = card;
  if (![from, to, fps].every(Number.isSafeInteger) || from < 0 || from >= to || fps <= 0 ||
      !["studio", "private"].includes(card.scope) || !["reference", "rejected"].includes(card.outcome))
    throw Error("Invalid library card.");
  if (!/^data:(video\/mp4|image\/(?:webp|jpeg));base64,[A-Za-z0-9+/]+={0,2}$/.test(media))
    throw Error("Library studies require an embedded MP4, WebP or JPEG.");
  const still = media.startsWith("data:image/");
  const rejected = card.outcome === "rejected";
  const name = esc(card.title);
  const tc = timecode(from, fps) + " – " + timecode(to, fps);
  const seconds = +((to - from) / fps).toFixed(2);
  const category = esc(cap(card.category.replaceAll("-", " ")));
  const citation = [
    card.scope === "private" ? "Private reference" : "Studio reference",
    card.id, card.title, card.source, "frames " + from + "–" + (to - 1) + " at " + fps + " fps",
    rejected ? "Rejected · " + card.failure : card.principle,
  ].join(" · ");
  return `<li data-category="${esc(card.category)}" data-outcome="${card.outcome}">
    <button class="pick" aria-pressed="false" aria-label="${index + 1}. ${category}, ${name}${rejected ? ", rejected" : ""}">
      <span class="thumb">
        ${still ? `<img alt="" src="${media}">` : `<video playsinline muted preload="auto" aria-hidden="true" data-sound="${audioHint(media)}" src="${media}"></video>`}
        <small>${still ? "Still" : seconds + "s"}</small>
      </span>
      <span class="caption"><span>${num(index + 1)}</span> ${category}</span>
      <strong>${name}</strong>
      ${rejected ? '<span class="rejection">Rejected</span>' : ""}
    </button>
    <template>
      <div class="summary">
        <small class="kicker">${num(index + 1)} &nbsp;/&nbsp; ${category}${rejected ? " &nbsp;·&nbsp; Rejected" : ""}</small>
        <h2>${name}</h2>
        <p class="lead">${esc(card.principle)}</p>
        <div class="lesson"><h3>${rejected ? "Why it failed" : "Why it works"}</h3>
        <p>${esc(rejected ? card.failure : card.why)}</p></div>
        <div class="byline">${esc(card.source)} &nbsp;·&nbsp; ${tc} &nbsp;·&nbsp; ${fps} fps</div>
      </div>
      <dl>
        <div><dt>Where to use it</dt><dd>${esc(card.applies)}</dd></div>
        <div><dt>${rejected ? "What to compare" : "Where it breaks"}</dt><dd>${esc(rejected ? card.why : card.failure)}</dd></div>
        <div><dt>Try it</dt><dd>${esc(card.example)}</dd></div>
        <div><dt>Usage rights</dt><dd>${esc(card.rights)}</dd></div>
        <div><dt>Source</dt><dd>${esc(card.source)} · frames ${from}–${to - 1} · ${fps} fps</dd></div>
        <div><dt>Reviewed by</dt><dd>${esc(card.reviewer)} · ${cap(card.scope)} · ${esc(card.id)}</dd></div>
        ${card.tags.length ? `<div><dt>Tags</dt><dd>${esc(card.tags.join(" · "))}</dd></div>` : ""}
      </dl>
      <span class="citation">${esc(citation)}</span>
    </template>
  </li>`;
}

/** One self-contained local document. Keep input strings out of executable
 * code and emit only the selected public or explicitly requested scope. */
export function libraryPage(items: LibraryCard[]): string {
  const scope = items[0]?.scope;
  if (items.some(c => c.scope !== scope)) throw Error("Export private and studio references separately.");
  const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"), "base64");
  const license = readFileSync(join(depDir("@fontsource-variable/geist"), "LICENSE"), "utf8");
  const hash = createHash("sha256").update(script).digest("base64");
  const categories = [...new Set(items.map(c => c.category))];
  const options = categories.map(c => `<option value="${esc(c)}">${esc(cap(c.replaceAll("-", " ")))}</option>`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; media-src data:; img-src data:; base-uri 'none'; form-action 'none'">
<title>Motion library · Continuity</title>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}${styles}</style></head>
<body><main>
<header>
  <div class="brand"><svg aria-hidden="true" viewBox="0 0 30 28"><path fill="currentColor" d="M0 25 8 3h7L7 25zM11 25l8-22h7l-8 22z"/><circle fill="currentColor" cx="26" cy="21.5" r="3.5"/></svg>Continuity</div>
  <h1>Motion library</h1>
  ${scope === "private" ? '<small class="private">Private</small>' : ""}
  <div id="filters">
    <label class="search">${icon("M16.5 16.5 21 21M18.5 10.75a7.75 7.75 0 1 1-15.5 0 7.75 7.75 0 0 1 15.5 0")}
      <input type="search" aria-label="Search studies" placeholder="Search studies" autocapitalize="off" autocomplete="off" spellcheck="false">
    </label>
    <label class="select"><select id="category" aria-label="Category"><option value="">All categories</option>${options.join("")}</select>${icon("M6 9l6 6 6-6")}</label>
  </div>
</header>
<section id="study" hidden aria-label="Selected study">
  <div id="player">
    <div id="stage"></div>
    <div id="controls">
      <button id="play" aria-label="Play" title="Play or pause (space)" disabled><svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="M5 3l12 7-12 7Z"/><path d="M4 3h4v14H4ZM12 3h4v14h-4Z"/></svg></button>
      <input type="range" min="0" max="1" step="0.001" value="0" aria-label="Excerpt time" disabled>
      <time></time>
      <button id="audio" aria-label="Unmute" title="Sound" disabled>${icon("M3 9v6h4l5 4V5L7 9z M16 9l6 6M22 9l-6 6")}${icon("M3 9v6h4l5 4V5L7 9z M16 9q3 3 0 6M19 6q6 6 0 12")}</button>
      <button id="expand" aria-label="Full screen" title="Full screen">${icon("M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5")}</button>
    </div>
    <p role="alert" id="error" hidden>This browser could not play the excerpt. Try a browser with MP4 support.</p>
  </div>
  <div id="direction">
    <div id="focus" aria-live="polite"></div>
    <div id="actions">
      <button id="more" aria-controls="notes" aria-expanded="false">Study notes ${icon("M5 12h14 M12 5v14")}</button>
      <button id="copy">${icon("M9 8h11v13H9z M4 16V3h11")}<span aria-live="polite">Copy citation</span></button>
    </div>
    <textarea id="manual" hidden readonly aria-label="Selected citation, copy with your keyboard"></textarea>
  </div>
  <div id="notes" hidden></div>
</section>
<nav aria-label="Browse studies">
  <h2 id="count" aria-live="polite"></h2>
  ${items.some(c => c.outcome === "rejected") ? '<button id="rejected" aria-pressed="false">Rejected only</button>' : ""}
  <button id="previous" aria-label="Previous study" title="Previous study (←)">${icon("M20 12H4 M11 5l-7 7 7 7")}</button>
  <button id="next" aria-label="Next study" title="Next study (→)">${icon("M4 12h16 M13 5l7 7-7 7")}</button>
</nav>
<ol>${items.map(entry).join("")}</ol>
<div id="empty" hidden><p>${items.length ? "No studies match these filters." : "No studies in this collection yet."}</p>${items.length ? '<button id="clear">Clear filters</button>' : ""}</div>
</main><pre hidden>${esc(license)}</pre><script>${script}</script></body></html>`;
}

const styles = `
*{box-sizing:border-box}
:root{color-scheme:dark;--base:#141413;--tile:#212120;--line:#393937;--ink:#f7f5ef;--soft:#bebdb8;--accent:#ff835a}
body{margin:0;background:var(--base);color:var(--ink);font:15px/1.45 Geist,sans-serif;letter-spacing:-.012em;overflow-wrap:anywhere}
main{width:min(92%,1640px);margin:0 auto 52px}
h1,h2,h3,p,dd,dl,ol{margin:0}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
button,input,textarea,select{font:inherit;letter-spacing:inherit;color:inherit;background:none;border:0;padding:0}
button,input[type=range],select{cursor:pointer}
button:disabled,input:disabled{opacity:.42;cursor:default}
header,.brand,#filters,.search,.select,button,#controls,#actions,nav,#empty{display:flex;align-items:center}
button{justify-content:center;min-height:36px;min-width:36px;border-radius:6px;gap:8px}
button:enabled:hover,.select:hover,.search:focus-within{background:#302f2e}
svg{flex:none}
header{height:82px;border-bottom:1px solid var(--line);gap:18px}
.brand{font-size:22px;font-weight:600;letter-spacing:-.05em;gap:7px}
.brand svg{color:var(--accent);width:25px;height:23px}
h1{font-size:21px;font-weight:410;line-height:1.04;letter-spacing:-.045em;padding-left:18px;border-left:1px solid #52514f}
#filters{margin-left:auto;gap:10px;font-size:14px}
.search,.select{border:1px solid var(--line);border-radius:7px;height:38px;gap:9px}
.search{width:min(20vw,245px);padding:0 12px}
.search svg,.select svg{width:17px;color:var(--soft)}
.search input{width:100%;min-width:0;outline:none}
.search:focus-within,.select:focus-within{border-color:var(--soft)}
.search input::placeholder{color:var(--soft)}
.select{position:relative}
select{appearance:none;padding:0 35px 0 12px;height:100%;max-width:210px}
option{background:var(--tile);color:var(--ink)}
.select svg{position:absolute;right:11px;pointer-events:none}
#study{display:grid;grid-template-columns:minmax(0,1.58fr) minmax(355px,1fr);align-items:start;gap:26px 4%;margin:32px 0 26px}
#stage,.thumb{position:relative;display:block;width:100%;aspect-ratio:16/9;overflow:hidden;background:#0a0a09;border-radius:10px}
video,img,canvas{display:block;width:100%;height:100%;object-fit:contain}
#stage{scroll-margin:20px}
#stage video{cursor:pointer}
#player:fullscreen{display:flex;flex-direction:column;background:#000;justify-content:center}
#player:fullscreen #stage{height:calc(100% - 64px);border-radius:0}
#player:fullscreen #controls{padding:0 20px}
#controls{gap:10px;margin-top:12px}
#play{background:var(--ink);color:var(--base);border-radius:50%;margin-right:5px}
#play:enabled:hover,#more:enabled:hover{background:#d8d6d1}
#play svg{width:19px}
#play path+path,#play.playing path:first-child,#audio svg+svg,#audio.live svg:first-child{display:none}
#play.playing path+path,#audio.live svg+svg{display:block}
input[type=range]{appearance:none;min-width:20px;flex:1;height:30px;background:linear-gradient(to right,var(--accent) var(--progress,0%),#4d4c49 0) 0 center/100% 3px no-repeat}
input[type=range]::-webkit-slider-thumb{appearance:none;width:11px;height:11px;border-radius:50%;background:var(--ink)}
input[type=range]::-moz-range-thumb{width:11px;height:11px;border:0;border-radius:50%;background:var(--ink)}
time{margin-left:5px;font-variant-numeric:tabular-nums;font-size:13px;color:var(--soft)}
#error{color:var(--accent);margin-top:12px}
#direction{padding-top:2px}
small,.byline,.caption,dt,h3,.rejection{font-size:12px;font-weight:500;line-height:1.35;color:var(--soft);letter-spacing:.065em;text-transform:uppercase}
.private,.kicker,.rejection{color:var(--accent)}
h2{font-weight:500;line-height:1.05;letter-spacing:-.05em;text-wrap:pretty}
#focus h2{margin:14px 0;font-size:clamp(34px,3.38vw,55px)}
.lead{font-size:clamp(17px,1.41vw,22px);line-height:1.4;letter-spacing:-.025em;text-wrap:pretty}
.lesson{border-top:1px solid var(--line);margin:20px 0 16px;padding-top:16px}
h3,dt{margin-bottom:6px;color:var(--ink)}
.lesson p,dd{font-size:clamp(14px,1.1vw,17px);color:var(--soft);line-height:1.48;text-wrap:pretty}
.byline{letter-spacing:0;font-size:13px;text-transform:none;font-weight:400;font-variant-numeric:tabular-nums}
#actions{margin-top:22px;gap:10px;font-size:14px;font-weight:500}
#actions button{height:40px;padding:0 14px}
#actions svg{width:17px}
#more{background:var(--ink);color:var(--base)}
#more[aria-expanded=true] svg{transform:rotate(45deg)}
#copy,#clear{border:1px solid var(--line)}
#manual{width:100%;font-size:14px;background:var(--tile);height:104px;padding:12px;margin-top:8px}
#notes{grid-column:1/-1;border-top:1px solid var(--line);padding-top:24px}
dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px 4%}
dd{white-space:pre-wrap}
nav{border-top:1px solid var(--line);gap:3px;padding:15px 0}
nav h2{font-size:21px;letter-spacing:-.03em;margin-right:auto}
#rejected,#clear{font-size:14px;border:1px solid var(--line);padding:0 12px}
#rejected{margin-right:10px}
#rejected[aria-pressed=true]{color:var(--accent);border-color:var(--accent)}
ol{padding:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:24px 1.4%;list-style:none}
.pick{display:block;width:100%;text-align:left}
.pick:enabled:hover{background:none;color:var(--accent)}
.thumb{border-radius:7px}
.thumb small{position:absolute;right:6px;bottom:6px;background:#111c;color:#fff;padding:3px 6px;border-radius:4px;letter-spacing:0;text-transform:none;font-weight:450}
.pick[aria-pressed=true] .thumb{outline:2px solid var(--accent);outline-offset:3px}
.pick[aria-pressed=true] .caption{color:var(--accent)}
.pick:enabled:hover .thumb{filter:brightness(1.09)}
.caption{display:block;margin:14px 0 5px;font-size:11px;letter-spacing:.05em}
.caption span{margin-right:4px;font-variant-numeric:tabular-nums}
strong{display:block;font-size:clamp(15px,1.17vw,19px);font-weight:500;line-height:1.23;letter-spacing:-.025em;text-wrap:pretty}
.rejection{display:block;font-size:11px;margin-top:7px}
#empty{flex-direction:column;justify-content:center;gap:16px;padding:80px 0;color:var(--soft)}
@media(max-width:1150px){
  #study{gap:23px 3%;margin-top:24px}
  .lesson{margin:15px 0;padding-top:12px}
  #actions{margin-top:15px}
  .caption{font-size:10px}
}
@media(max-width:940px){
  header{height:auto;flex-wrap:wrap;padding:16px 0;gap:14px}
  #filters{width:100%;margin-left:0}
  .search{width:auto;flex:1;min-width:0}
  #study{grid-template-columns:auto;margin:18px 0 26px}
  #focus h2{margin:8px 0}
  ol{grid-template-columns:repeat(3,minmax(0,1fr));column-gap:3%}
  dl{grid-template-columns:repeat(2,minmax(0,1fr))}
  .caption{font-size:11px}
}
@media(max-width:600px){
  .brand,h1{font-size:18px}
  h1{padding-left:12px}
  header{gap:12px}
  .brand svg{width:20px}
  .private{font-size:10px}
  #filters{gap:6px}
  .search{padding:0 8px;gap:6px}
  select{max-width:145px;font-size:13px;padding:0 29px 0 8px}
  .select svg{right:7px}
  #study{gap:18px}
  #stage{border-radius:7px}
  #controls{gap:4px;margin-top:9px}
  #play{min-width:32px;min-height:32px}
  #actions{gap:6px}
  #actions button{padding:0 10px;gap:6px}
  time{font-size:12px}
  nav h2{font-size:18px}
  #rejected{font-size:13px;padding:0 8px;margin-right:2px}
  ol{grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 4%}
  dl{grid-template-columns:auto;gap:18px}
  .caption{margin-top:11px}
}
`;

const script = String.raw`
"use strict";
const $ = s => document.querySelector(s);
const list = [...document.querySelectorAll("li")];
const search = $('input[type="search"]'), category = $("#category"), rejected = $("#rejected");
const play = $("#play"), audio = $("#audio"), slider = $('input[type="range"]');
const stage = $("#stage"), player = $("#player"), error = $("#error");
const notes = $("#notes"), more = $("#more"), label = $("#copy span"), manual = $("#manual");
let chosen, results = [], video, tick, citation;
const preview = row => row.querySelector("video,img");
function reveal() {
  if (chosen && stage.getBoundingClientRect().top < 0) stage.scrollIntoView();
}
for (const row of list) {
  row.querySelector("button").onclick = () => { select(row); reveal(); };
  const clip = preview(row);
  if (clip.tagName !== "VIDEO") continue;
  // Capture a still so throttled offscreen video elements do not leave
  // black tiles on mobile. Keep the original media for the player.
  clip.onseeked = () => {
    if (!clip.videoWidth || clip.hidden) return;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(clip.videoWidth, 540);
    canvas.height = Math.round(canvas.width * clip.videoHeight / clip.videoWidth);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(clip, 0, 0, canvas.width, canvas.height);
    clip.hidden = true;
    clip.after(canvas);
  };
  const poster = () => { if (Number.isFinite(clip.duration)) clip.currentTime = clip.duration * .45; };
  if (clip.readyState >= 1) poster();
  else clip.onloadedmetadata = poster;
}
function state() {
  const playing = video && !video.paused;
  play.classList.toggle("playing", !!playing);
  play.setAttribute("aria-label", playing ? "Pause" : "Play");
  audio.classList.toggle("live", !!video && !video.muted);
  audio.setAttribute("aria-label", video && !video.muted ? "Mute" : "Unmute");
}
function progress() {
  cancelAnimationFrame(tick);
  if (!video || !Number.isFinite(video.duration) || !video.duration) return;
  const t = video.currentTime;
  slider.value = t / video.duration;
  slider.style.setProperty("--progress", (100 * slider.value) + "%");
  $("time").textContent = t.toFixed(2) + " / " + video.duration.toFixed(2) + "s";
  slider.setAttribute("aria-valuetext", $("time").textContent);
  if (!video.paused) tick = requestAnimationFrame(progress);
}
function details(open) {
  more.setAttribute("aria-expanded", String(open));
  notes.hidden = !open;
}
function select(row) {
  if (chosen === row) return;
  cancelAnimationFrame(tick);
  if (video) video.pause();
  video = null;
  stage.replaceChildren();
  if (chosen) chosen.querySelector("button").setAttribute("aria-pressed", "false");
  chosen = row;
  details(false);
  manual.value = "";
  manual.hidden = error.hidden = true;
  label.textContent = "Copy citation";
  if (!row) return;
  row.querySelector("button").setAttribute("aria-pressed", "true");
  const content = row.querySelector("template").content.cloneNode(true);
  $("#focus").replaceChildren(content.querySelector(".summary"));
  notes.replaceChildren(content.querySelector("dl"));
  citation = content.querySelector(".citation").textContent;
  const item = preview(row).cloneNode(false);
  item.hidden = false;
  const movie = item.tagName === "VIDEO";
  $("#controls").hidden = !movie;
  item.removeAttribute("aria-hidden");
  const title = $("#focus h2").textContent;
  item.setAttribute(movie ? "aria-label" : "alt", title);
  const fail = () => {
    if (item.parentNode !== stage) return;
    error.hidden = false;
    error.textContent = movie ? "Playback failed. Try a browser with MP4 support." : "This still could not be displayed.";
    play.disabled = audio.disabled = slider.disabled = true;
  };
  item.onerror = fail;
  if (movie) {
    video = item;
    video.muted = true;
    audio.hidden = video.dataset.sound !== "true";
    play.disabled = audio.disabled = slider.disabled = true;
    $("time").textContent = "";
    slider.value = 0;
    slider.style.setProperty("--progress", "0%");
    state();
    item.onloadedmetadata = () => {
      if (item !== video) return;
      if (!Number.isFinite(video.duration) || !video.duration) return fail();
      play.disabled = audio.disabled = slider.disabled = false;
      progress();
    };
    item.onplay = item.onpause = item.onseeked = () => {
      if (video === item) { state(); progress(); }
    };
    item.onclick = () => play.click();
  }
  stage.append(item);
}
function update() {
  const words = search.value.toLowerCase().trim().split(/\s+/);
  const failures = rejected && rejected.getAttribute("aria-pressed") === "true";
  results = list.filter(row => {
    const text = row.querySelector("template").content.textContent.toLowerCase();
    row.hidden = !!((category.value && category.value !== row.dataset.category) ||
      (failures && row.dataset.outcome !== "rejected") || words.some(w => !text.includes(w)));
    return !row.hidden;
  });
  const n = results.length;
  $("#count").textContent = n + (n === 1 ? " study" : " studies");
  $("#study").hidden = !n;
  $("#empty").hidden = n > 0;
  $("#previous").disabled = $("#next").disabled = n < 2;
  if (!results.includes(chosen)) select(results[0]);
}
function step(n) {
  if (results.length) select(results[(results.indexOf(chosen) + n + results.length) % results.length]);
  reveal();
}
$("#previous").onclick = () => step(-1);
$("#next").onclick = () => step(1);
search.oninput = category.onchange = update;
if (rejected) rejected.onclick = () => {
  rejected.setAttribute("aria-pressed", rejected.getAttribute("aria-pressed") !== "true");
  update();
  reveal();
};
if ($("#clear")) $("#clear").onclick = () => {
  category.value = search.value = "";
  if (rejected) rejected.setAttribute("aria-pressed", "false");
  update();
  search.focus();
};
more.onclick = () => {
  details(notes.hidden);
  if (!notes.hidden && notes.getBoundingClientRect().top > innerHeight - 80)
    more.scrollIntoView({ block: "start" });
};
$("#copy").onclick = async () => {
  const text = citation;
  try {
    await navigator.clipboard.writeText(text);
    if (text === citation) label.textContent = "Copied";
  } catch {
    // Offline file viewers may disallow clipboard access.
    if (text !== citation) return;
    manual.value = text;
    manual.hidden = false;
    manual.select();
    label.textContent = "Select citation";
  }
};
play.onclick = async () => {
  const v = video;
  if (!v) return;
  if (!v.paused) return v.pause();
  if (v.ended) v.currentTime = 0;
  try { await v.play(); }
  catch { if (v === video && v.error) v.onerror(); }
};
audio.onclick = () => { if (video) video.muted = !video.muted; state(); };
slider.oninput = () => {
  if (!video) return;
  video.pause();
  video.currentTime = video.duration * slider.value;
  progress();
};
const expand = $("#expand");
expand.hidden = !document.fullscreenEnabled;
expand.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await player.requestFullscreen();
  } catch { expand.hidden = true; }
};
document.onfullscreenchange = () => expand.setAttribute("aria-label", document.fullscreenElement ? "Exit full screen" : "Full screen");
document.onkeydown = e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches("input,select,textarea")) return;
  if (e.key === "/" && !document.fullscreenElement) search.focus();
  else if (e.key === " " && !e.target.matches("button") && video) play.click();
  else if (e.key === "ArrowRight" && !document.fullscreenElement) step(1);
  else if (e.key === "ArrowLeft" && !document.fullscreenElement) step(-1);
  else return;
  e.preventDefault();
};
update();
`;
