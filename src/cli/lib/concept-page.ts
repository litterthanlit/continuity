import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { depDir, resolveDep } from "../../paths.js";
import type { ConceptSet } from "../../spec/concepts.js";

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const icon = (path: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const fields = (pairs: [string, string][]) =>
  `<dl>${pairs.map(([label, value]) => `<dt>${label}</dt><dd>${esc(value)}</dd>`).join("")}</dl>`;
const letters = ["A", "B", "C"];

/** Project only the public brief, treatments and packaged tests. The script contains no project data. */
export function conceptPage(set: ConceptSet, digest: string, media: { poster: string; video: string }[]): string {
  const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");
  const license = readFileSync(join(depDir("@fontsource-variable/geist"), "LICENSE"), "utf8");
  const hash = createHash("sha256").update(script).digest("base64");
  const title = esc(set.title);
  const cards = set.routes.map((route, i) => {
    const { poster, video } = media[i];
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(poster) || !/^data:video\/mp4;base64,[A-Za-z0-9+/]+=*$/.test(video))
      throw new Error("Concept screening needs embedded JPEG and MP4 media.");
    const name = esc(route.title);
    return `<article aria-labelledby="name-${i}">
      <button class="film" aria-label="Focus on ${letters[i]}, ${name}" aria-pressed="false">
        <video playsinline muted preload="auto" aria-label="${name}" poster="${poster}" src="${video}"></video>
        ${icon("M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5")}
      </button>
      <h2 id="name-${i}"><span>${letters[i]}</span>${name}</h2>
      <p>${esc(route.premise)}</p>
      <p class="risk"><strong>Risk</strong> ${esc(route.risk)}</p>
      <details><summary>Concept notes</summary>${fields([
        ["Opening", route.opening], ["Mechanism", route.mechanism], ["Product action", route.action],
        ["Turn", route.turn], ["Payoff", route.payoff], ["Feeling", route.feeling], ["Visual rule", route.visualRule],
        ["Rhythm", route.rhythm], ["Sound", route.sound], ["Cost", route.cost],
      ])}</details>
    </article>`;
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; media-src data:; img-src data:; base-uri 'none'; form-action 'none'">
<title>${title} · Concept screening</title>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}${styles}</style></head>
<body data-aspect="${esc(set.aspect)}"><main>
<header>
  <div class="word"><svg width="25" height="23" viewBox="0 0 30 28" aria-hidden="true"><path fill="currentColor" d="M0 25 8 3h7L7 25zM11 25l8-22h7l-8 22z"/><circle fill="currentColor" cx="26" cy="21.5" r="3.5"/></svg>Continuity</div>
  <small>Concept screening</small>
</header>
<section class="brief">
  <div><h1>${title}</h1><p>${esc(set.benefit)}</p></div>
  <small>${esc(set.aspect)} · ${esc(String(set.duration))}s film · Silent tests</small>
  <details><summary>Shared brief</summary>${fields([
    ["Audience", set.audience], ["Product proof", set.proof], ["Call to action", set.cta], ["Budget", set.budget],
  ])}</details>
</section>
<nav aria-label="Motion tests">
  <button id="play" disabled title="Play or pause (space)"><svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 1L15 8L3 15Z"/><path d="M3 2H7V14H3ZM9 2H13V14H9Z"/></svg><span>Play all</span></button>
  <button id="replay" disabled aria-label="Replay from start" title="Replay from start">${icon("M4 3v6h6 M4 9a8 8 0 1 1 0 6")}</button>
  <input id="seek" aria-label="Motion test time" type="range" min="0" max="1" value="0" step="0.01" disabled>
  <time>0.00 / –</time>
  <div class="views" role="group" aria-label="View">${["All", ...letters].map((label, i) => `<button aria-pressed="${i === 0}">${label}</button>`).join("")}</div>
</nav>
<p id="error" role="alert" hidden>Couldn’t play the tests. Open this file in a browser with H.264 playback.</p>
<div id="films">${cards.join("")}</div>
<section class="note" data-digest="${esc(digest)}">
  <div><h2 id="question">Which idea would you develop?</h2>
    <div class="options" role="radiogroup" aria-labelledby="question">
      ${set.routes.map((r, i) => `<label><input type="radio" name="choice" value="${esc(r.id)}" aria-label="${letters[i]}, ${esc(r.title)}"><span>${letters[i]}</span></label>`).join("")}
      <label><input type="radio" name="choice" value="none"><span>Reject all</span></label>
    </div>
  </div>
  <label for="reason">Why?<textarea id="reason" rows="2" maxlength="1000" required autocomplete="off" spellcheck="false" placeholder="What stayed with you, or what was missing?"></textarea></label>
  <div><button id="save" disabled>${icon("M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4")}Save note</button></div>
  <p id="status" role="status">Save a private JSON file to keep your draft. Nothing is sent or approved.</p>
</section>
</main><pre hidden>${esc(license)}</pre><script>${script}</script></body></html>`;
}

const styles = `
*{box-sizing:border-box}
:root{color-scheme:dark;--ink:#f7f5ef;--soft:#bebdb8;--line:#393937;--accent:#ff7851;--bg:#141413;--ratio:16/9}
body{margin:0;color:var(--ink);background:var(--bg);font:15px/1.45 Geist,sans-serif;overflow-wrap:anywhere;letter-spacing:-.012em}
main{width:min(92%,1680px);margin:0 auto 56px}
header,.word,nav,.views,button,.options,.note{display:flex;align-items:center}
header{height:68px;border-bottom:1px solid var(--line);justify-content:space-between}
.word{gap:7px;letter-spacing:-.05em;font-size:21px;font-weight:600}
.word svg,#error{color:var(--accent)}
small,time,dt,h2 span{font:12px/1.4 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.065em;color:var(--soft)}
h1,h2,p,dl,dd{margin:0}
h1,h2{font-weight:500;line-height:1.1;letter-spacing:-.05em}
h1{font-size:clamp(34px,3.8vw,60px);text-wrap:balance}
h2{font-size:clamp(23px,1.9vw,32px);letter-spacing:-.04em}
.brief{display:grid;grid-template-columns:1fr auto;align-items:end;gap:8px 26px;padding:32px 0 21px}
.brief>div{grid-row:span 2}
.brief p{color:var(--soft);font-size:clamp(16px,1.24vw,20px);margin-top:9px;max-width:80ch;text-wrap:pretty}
.brief small{text-align:right}
.brief details{grid-column:1/-1}
.brief details:not([open]){grid-column:2;align-self:start}
.brief summary{width:fit-content;margin-left:auto}
button,textarea{font:inherit;color:inherit;background:none;border:0;padding:0}
button,summary,input,.options label{cursor:pointer}
button,summary{font-size:14px;font-weight:500;min-height:42px}
button{justify-content:center;min-width:42px;border-radius:6px;gap:8px}
button:disabled,input:disabled{opacity:.55;cursor:default}
:focus-visible,.options input:focus-visible+span{outline:2px solid var(--accent);outline-offset:3px}
nav{position:sticky;top:0;z-index:2;gap:8px;background:var(--bg);padding:10px 0 19px}
#play,#save{background:var(--ink);color:var(--bg);border-radius:24px;padding:0 20px;white-space:nowrap;min-width:113px}
#play:not(.playing) path+path,#play.playing path:first-child{display:none}
#seek{flex:1;min-width:0;height:40px;margin:0 10px 0 4px;accent-color:var(--accent);appearance:none;background:linear-gradient(to right,var(--accent) var(--progress,0%),#51514e 0) center/100% 3px no-repeat}
#seek::-webkit-slider-thumb{appearance:none;width:14px;height:14px;border-radius:50%;background:var(--accent)}
#seek::-moz-range-thumb{width:14px;height:14px;border:none;border-radius:50%;background:var(--accent)}
time{letter-spacing:0;font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}
.views{margin-left:18px;border:1px solid var(--line);border-radius:8px;padding:2px;gap:2px}
.views button{min-height:36px;color:var(--soft)}
.views [aria-pressed=true],.views button:hover,#replay:hover{color:var(--ink);background:#353533}
#films{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 clamp(16px,2vw,36px)}
article:not([hidden]){display:grid;grid-template-rows:subgrid;grid-row:span 5;align-items:start}
.film{width:100%;position:relative;background:#0a0a09;border-radius:9px;overflow:hidden}
body[data-aspect="9:16"]{--ratio:9/16}
body[data-aspect="4:5"]{--ratio:4/5}
body[data-aspect="1:1"]{--ratio:1}
video{display:block;width:100%;aspect-ratio:var(--ratio);max-height:64dvh;object-fit:contain}
.film svg{position:absolute;right:9px;bottom:9px;width:34px;height:34px;padding:7px;background:#151515b8;opacity:0;border-radius:6px}
.film:hover svg,.film:focus-visible svg{opacity:1}
article h2{display:flex;align-items:center;margin:20px 0 12px;gap:12px}
article p{text-wrap:pretty}
h2 span{font-size:15px;line-height:1;color:var(--accent)}
.risk{font-size:14px;color:var(--soft);margin:10px 0}
strong{color:var(--ink);font-weight:550;margin-right:4px}
summary{list-style:none;display:flex;align-items:center;gap:8px;width:fit-content}
summary::-webkit-details-marker{display:none}
summary:after{content:"+";font:18px monospace;color:var(--accent)}
details[open] summary:after{content:"−"}
summary:hover{color:var(--accent)}
dl{display:grid;grid-template-columns:minmax(74px,26%) 1fr;gap:13px;font-size:14px;color:var(--soft);border-top:1px solid var(--line);padding-top:16px}
dt{font-size:11px;margin-top:3px}
#films.solo{display:block}
.solo article:not([hidden]){grid-template-columns:minmax(0,2fr) minmax(270px,1fr);grid-template-rows:auto auto auto 1fr;gap:0 3vw}
.solo .film{grid-row:span 4}
.solo h2{margin-top:4px;font-size:clamp(26px,2.4vw,36px)}
.note{margin-top:26px;padding-top:26px;border-top:1px solid var(--line);gap:10px 26px;flex-wrap:wrap;align-items:end}
.note h2{font-size:23px}
.note>label{flex:1 1 280px;font-weight:500;font-size:14px}
.options{gap:6px;margin-top:14px}
.options label{position:relative}
.options input{position:absolute;opacity:0}
.options span{display:block;border:1px solid #52524f;border-radius:7px;padding:10px 15px;min-width:46px;text-align:center;font-size:14px}
.options span:hover{border-color:var(--ink)}
.options input:checked+span,#save:enabled,#play:enabled:hover{background:var(--accent);border-color:var(--accent);color:var(--bg)}
textarea{display:block;border:1px solid #52524f;border-radius:7px;padding:10px 14px;resize:vertical;font-size:16px;font-weight:400;width:100%;margin-top:6px}
textarea::placeholder{color:#aaa9a4}
#status{color:var(--soft);font-size:13px;flex-basis:100%}
@media(max-width:850px){
  header{height:58px}.word{font-size:18px}small{font-size:10px}
  .brief{padding:21px 0 0}.brief>div{grid-column:1/-1}.brief small{text-align:left;align-self:center}
  .brief:has(details[open]) small{display:none}
  nav{flex-wrap:wrap;gap:4px;padding:8px 0 12px}.views{margin-left:auto}
  #films,article:not([hidden]),.solo article:not([hidden]){display:block}
  article:not(:first-child){margin-top:28px}.solo article:not(:first-child){margin-top:0}
  article h2,.solo h2{font-size:25px;margin:16px 0 8px}
  .note{gap:16px}.note>label{flex-basis:100%}
}
@media(max-width:600px){
  #play{min-width:94px;padding:0 13px}.views button{min-width:37px}
  #seek{order:1;flex:1 1 52%;margin:0;height:32px}time{order:2;margin-left:10px}
}
`;

const script = `
"use strict";
const $ = s => document.querySelector(s);
const views = [...document.querySelectorAll(".views button")];
const cards = [...document.querySelectorAll("article")];
const videos = cards.map(c => c.querySelector("video"));
const play = $("#play"), replay = $("#replay"), seek = $("#seek");
let focus = 0, leader, tick, attempt = 0;
function label(){
  const playing = leader && !leader.paused;
  play.classList.toggle("playing", playing);
  $("#play span").textContent = (playing ? "Pause" : "Play") + (focus ? " " + views[focus].textContent : " all");
}
function show(view){
  focus = view;
  $("#films").classList.toggle("solo", !!focus);
  views.forEach((b,i) => b.setAttribute("aria-pressed", i === focus));
  cards.forEach((card,i) => {
    card.hidden = focus !== 0 && i + 1 !== focus;
    card.querySelector("button").setAttribute("aria-pressed", i + 1 === focus);
  });
  label();
  const nav = $("nav").getBoundingClientRect();
  if (nav.top <= 0) window.scrollBy(0, $("#films").getBoundingClientRect().top - nav.height);
}
views.forEach((b,i) => b.onclick = () => show(i));
cards.forEach((c,i) => c.querySelector("button").onclick = () => show(focus ? 0 : i+1));

// Keep all tests on the same clock, including while switching views.
function paint(){
  const t = leader.currentTime;
  seek.value = t;
  seek.style.setProperty("--progress", 100 * t / leader.duration + "%");
  seek.setAttribute("aria-valuetext", t.toFixed(2) + " seconds");
  $("time").textContent = t.toFixed(2) + " / " + leader.duration.toFixed(2);
  if (leader.paused) return;
  for (const v of videos) {
    if (v !== leader && !v.seeking && Math.abs(v.currentTime - t) > 0.08) v.currentTime = Math.min(t, v.duration);
  }
  tick = requestAnimationFrame(paint);
}
function pause(){
  ++attempt;
  cancelAnimationFrame(tick);
  videos.forEach(v => v.pause());
  label();
}
function jump(t){
  pause();
  videos.forEach(v => v.currentTime = Math.min(t,v.duration));
  paint();
}
function failed(){
  pause();
  $("#error").hidden = false;
}
function ready(){
  if (videos.some(v => v.error)) return failed();
  if (leader || !videos.every(v => Number.isFinite(v.duration))) return;
  leader = videos.reduce((a,b) => a.duration >= b.duration ? a : b);
  leader.onended = () => {
    pause();
    for (const v of videos) if (v !== leader && v.currentTime < v.duration) v.currentTime = v.duration;
    paint();
  };
  seek.max = leader.duration;
  play.disabled = replay.disabled = seek.disabled = false;
  paint();
}
function start(){
  if (leader.ended) jump(0);
  const n = ++attempt;
  Promise.all(videos.map(v => v.play())).catch(() => { if (n === attempt) failed(); });
  label();
  paint();
}
play.onclick = () => leader.paused ? start() : jump(leader.currentTime);
replay.onclick = () => { jump(0); start(); };
seek.oninput = () => jump(Number(seek.value));
videos.forEach(v => { v.onloadedmetadata = ready; v.onerror = failed; });
ready();
document.onkeydown = e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.target.matches("input,textarea")) return;
  if (e.key === "Escape") show(0);
  else if (e.key === " " && !e.target.matches("button,summary")) play.click();
  else return;
  e.preventDefault();
};

const reason = $("#reason"), save = $("#save"), statusLine = $("#status"), hint = statusLine.textContent;
const choice = () => $('input[name="choice"]:checked');
function validate(){
  save.disabled = !choice() || !reason.value.trim();
  statusLine.textContent = hint;
}
$(".note").oninput = validate;
save.onclick = () => {
  const note = {version:1,digest:$(".note").dataset.digest,choice:choice().value,reason:reason.value.trim()};
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(note,null,2)], {type:"application/json"}));
  link.download = "continuity-concept.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),30000);
  statusLine.textContent = "Check your downloads for continuity-concept.json. Share it only with your project team.";
};
`;
