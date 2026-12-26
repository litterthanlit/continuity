import { readFileSync } from "node:fs";
import { resolveDep } from "../../paths.js";
import type { AnimaticPlan, Cue } from "./animatic-plan.js";

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function animaticPage(plan: AnimaticPlan) {
  const { fps, frames, shots, warnings } = plan;
  const title = esc(plan.title);
  const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");
  const count = (n: number) => String(n).padStart(2, "0");
  const pct = (n: number) => (n / frames) * 100 + "%";
  const cue = (c: Cue) =>
    `<button data-frame="${c.frame}"><time>f${c.frame}${c.end !== undefined ? "–" + c.end : ""}</time> ${esc(c.label)}</button>`;
  const list = shots
    .map(
      (s, i) => `<article data-name="${count(i + 1)} · ${esc(s.id)}" data-first="${s.from}" data-last="${s.to}">
    <button class="shot" data-frame="${s.from}"><span>${count(i + 1)}</span> ${esc(s.id)}<time>${s.from}–${s.to}</time></button>
    <p>${esc(s.intent)}</p>
    <small>${s.source} · ${s.camera ? esc(s.camera) + " · " : ""}${esc(s.transition)}</small>
    ${s.poses.length ? "<div>Board poses</div>" + s.poses.map((frame, j) => cue({ frame, label: s.poseLabels?.[j] ?? "Pose " + (j + 1) })).join("") : ""}
    ${s.beats.length ? "<div>Beats</div>" + s.beats.map(cue).join("") : ""}
    ${s.cues.length ? "<div>Sound plan</div>" + s.cues.map(cue).join("") : ""}
  </article>`,
    )
    .join("");
  const sections = shots.map((s, i) => `<i style="left:${pct(s.from)};width:${pct(s.to - s.from + 1)}">${count(i + 1)}</i>`).join("");
  const marks = [...new Set(shots.flatMap((s) => s.cues.map((c) => c.frame)))].map((n) => `<b style="left:${pct(n)}"></b>`).join("");
  const icon = (d: string) =>
    `<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src 'self' file: data:">
<title>${title} · Animatic</title>
<style>
@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font})}
*{box-sizing:border-box}body{margin:0 auto;padding:0 clamp(16px,4vw,70px) 32px;max-width:1700px;background:#111214;color:#f5f5f6;font:15px/1.45 Geist,sans-serif}
header,nav,footer,.shot,.summary{display:flex;align-items:center;gap:12px}
header{margin:28px 0 22px;justify-content:space-between}
h1{font-size:clamp(23px,3vw,38px);font-weight:550;line-height:1.15;letter-spacing:-.04em;margin:4px 0;overflow-wrap:anywhere}
.summary,small,footer,article div{color:#aaaeb8;font-size:13px}
.summary:before{content:"";width:8px;height:8px;border-radius:50%;background:#7ea4ff}
button{color:inherit;background:none;border:none;cursor:pointer;font:inherit;padding:0;text-align:left}
button:focus-visible,input:focus-visible{outline:2px solid #8eafff;outline-offset:3px}
button:hover,.shot:hover{color:#9eb9ff}header button{border:1px solid #484a50;border-radius:32px;padding:8px 16px;flex-shrink:0}
main{display:grid;grid-template-columns:minmax(0,1fr) clamp(300px,26vw,390px);gap:clamp(20px,3vw,50px)}
section{min-width:0}video{display:block;width:100%;height:auto;max-height:62vh;background:black;cursor:pointer}
aside{max-height:calc(62vh + 108px);overflow:auto;scrollbar-color:#555861 transparent}
article{border-top:1px solid #35373d;padding:16px 12px 20px;overflow-wrap:anywhere}
article.active{background:#1c2335;border-color:#789dff}article.active .shot span{color:#91afff}
.shot{font-size:17px;font-weight:550;width:100%;letter-spacing:-.02em}
.shot span{color:#8f949e}.shot time{margin-left:auto;white-space:nowrap}time,i{font:13px ui-monospace,monospace;font-variant-numeric:tabular-nums}
article p{margin:8px 0 3px;color:#dddfe3}article div{margin-top:13px}
article button:not(.shot){display:block;font-size:14px;padding:3px 0}article time{color:#acb3c2}
nav{margin:14px 0 10px;gap:8px}
nav button{display:grid;place-items:center;min-width:38px;min-height:38px;border-radius:100%}
nav button:hover{background:#30333a}nav time:last-child{margin-left:auto;color:#a6aab3}
#play{background:#f2f3f5;color:#111214}#play:hover{background:#a6beff}
#play svg+svg,#play.running svg:first-child{display:none}#play.running svg+svg{display:block}
#track{position:relative;height:34px;background:#32353a;overflow:hidden}
i{position:absolute;background:#292c31;top:0;bottom:0;padding:9px 5px;color:#b8bbc4;border-left:1px solid #111214;overflow:hidden}
b{position:absolute;width:3px;height:7px;top:0;background:#edb879}
input{position:absolute;inset:0;width:100%;height:100%;margin:0;cursor:ew-resize;opacity:0}
#track:focus-within{outline:2px solid #88aaff}#line{position:absolute;top:0;bottom:0;width:2px;background:#87aaff;box-shadow:-1px 0 6px #101523}
footer{justify-content:space-between;flex-wrap:wrap;margin-top:12px;gap:5px}#shot-label{color:#97b5ff}
ul{padding:0;list-style:none;color:#b8bdc6;font-size:14px}li{margin:6px 0}
.clean main{display:block}.clean aside,.clean footer,.clean ul,.clean #track{display:none}.clean video{max-height:calc(100dvh - 200px)}
@media(max-width:850px){main{display:block}aside{max-height:none;margin-top:24px}header{margin:16px 0}.summary{font-size:11px;gap:6px;flex-wrap:wrap}nav{gap:4px}time{font-size:12px}header button{font-size:13px;padding:7px 10px}}
</style></head>
<body>
<header><div><div class="summary">Silent animatic · ${plan.aspect} · ${fps} fps · ${(frames / fps).toFixed(2)} s</div><h1>${title}</h1></div>
<button id="clean" aria-pressed="false">Hide notes</button></header>
<main><section>
<video muted playsinline preload="auto" aria-label="Silent timing preview" src="animatic.mp4"></video>
<p id="error" hidden>Open this page alongside animatic.mp4 in a browser with H.264 playback.</p>
<nav aria-label="Playback">
<button id="prev" title="Previous frame (←)" aria-label="Previous frame">${icon("M4 4h2v12H4z M16 4L7 10l9 6z")}</button>
<button id="play" aria-label="Play" title="Play or pause (space)">${icon("M6 3l11 7-11 7z")}${icon("M5 4h4v12H5z M12 4h4v12h-4z")}</button>
<button id="next" title="Next frame (→)" aria-label="Next frame">${icon("M14 4h2v12h-2z M4 4l9 6-9 6z")}</button>
<time id="clock"></time><time id="counter"></time></nav>
<div id="track">${sections}${marks}<div id="line"></div>
<input type="range" min="0" max="${frames - 1}" value="0" aria-label="Frame" id="scrub"></div>
<footer><span id="shot-label"></span><span>Space to play · ← → to step</span></footer>
<ul>${warnings.map((w) => "<li>" + esc(w) + "</li>").join("")}</ul></section>
<aside aria-label="Shot list">${list}</aside></main>
<script>
const el = id => document.getElementById(id);
const video = document.querySelector("video"), shots = Array.from(document.querySelectorAll("article"));
const fps=${fps}, last=${frames - 1}, pad = n => String(n).padStart(2,"0");
let current=0, active, tick;
function show(n){
  current=Math.max(0,Math.min(last,n));
  el("scrub").value=current;
  el("counter").textContent="f"+current+" / "+last;
  el("clock").textContent=[Math.floor(current/(fps*60)),Math.floor(current/fps)%60,current%fps].map(pad).join(":");
  el("line").style.left="calc("+(100*current/Math.max(1,last))+"% - "+(current?2:0)+"px)";
  let now=shots.filter(s => current>=+s.dataset.first && current<=+s.dataset.last);
  if(now.at(-1)!==active || now.length!==document.querySelectorAll(".active").length){
    shots.forEach(s=>s.classList.toggle("active",now.includes(s)));
    el("shot-label").textContent=now.map(s=>s.dataset.name).join(" → ");
    active=now.at(-1);
    const list=document.querySelector("aside");
    if(active && list.scrollHeight>list.clientHeight)list.scrollTop=active.offsetTop-shots[0].offsetTop;
  }
}
function go(n){
  video.pause();
  show(n);
  video.currentTime=(current+0.25)/fps;
}
function toggle(){if(video.paused){if(video.ended)go(0);video.play().catch(()=>{el("error").hidden=false})}else video.pause()}
function update(){
  if(video.paused)return;
  show(Math.floor(video.currentTime*fps));
  tick=requestAnimationFrame(update);
}
video.onplay=()=>{el("play").classList.add("running");el("play").setAttribute("aria-label","Pause");update()};
video.onpause=()=>{cancelAnimationFrame(tick);el("play").classList.remove("running");el("play").setAttribute("aria-label","Play")};
video.onended=()=>show(last);
video.onerror=()=>{el("error").hidden=false};
if(video.error)el("error").hidden=false;
el("play").onclick=video.onclick=toggle;
el("prev").onclick=()=>go(current-1);
el("next").onclick=()=>go(current+1);
el("scrub").oninput=e=>go(+e.target.value);
document.querySelectorAll("[data-frame]").forEach(b=>b.onclick=()=>go(+b.dataset.frame));
el("clean").onclick=()=>{
  const clean=document.body.classList.toggle("clean");
  el("clean").textContent=clean?"Show notes":"Hide notes";
  el("clean").setAttribute("aria-pressed",String(clean));
};
document.onkeydown=e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.key==="ArrowLeft")go(current-1);
  else if(e.key==="ArrowRight")go(current+1);
  else if(e.key===" "&&e.target.tagName!=="BUTTON")toggle();
  else if(e.key==="Escape"&&document.body.classList.contains("clean"))el("clean").click();
  else return;
  e.preventDefault();
};
show(0);
</script></body></html>`;
}
