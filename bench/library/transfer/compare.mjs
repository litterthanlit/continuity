// Build an offline study from the four existing, timed motion tests.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { depDir, resolveDep } from "../../../src/paths.js";
import { selectLibrary } from "../../../src/cli/lib/library.js";

const tags = ["control", "tracking"];
const off = await selectLibrary({ tags, enabled: false });
const on = await selectLibrary({ tags, enabled: true });
const model = on.find(s => s.id === "studio/tempo-turn" && s.outcome === "reference");
if (off.length || !model) throw Error("The referenced treatment is unavailable. Leave it out of the study.");
const esc = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"), "base64");
const license = readFileSync(join(depDir("@fontsource-variable/geist"), "LICENSE"), "utf8");
const studies = [
  ["Noctra", "Follow the engraved stops from ƒ8 to ƒ2. When can you read the setting and see the iris open?"],
  ["Papira", "Follow the handle across the paper. When do the two inks and the complete word become legible?"],
];
const pairs = studies.map(([name, text], i) => {
  const films = ["off", "on"].map(mode => {
    const data = readFileSync(join(import.meta.dirname, name.toLowerCase() + "-" + mode + ".mp4"), "base64");
    return `<figure><figcaption>${mode === "off" ? "Whole product · Retrieval off" : "Track and settle · Retrieval on"}</figcaption>
      <video playsinline muted preload="auto" aria-label="${name} with retrieval ${mode}" src="data:video/mp4;base64,${data}"></video></figure>`;
  }).join("");
  return `<section ${i ? "hidden" : ""}><h1>${name}</h1><p>${text}</p><div class="films">${films}</div></section>`;
}).join("");

const script = `
const $ = s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
const tabs=all("header button"), sections=all("section"), scrub=$("input"), play=$("#play");
let pair=all("video").slice(0,2), raf, frame=0, step=0;
function paint(n) {
  frame=Math.min(119,Math.max(0,n)); scrub.value=frame;
  $("output").textContent=String(frame).padStart(3,"0")+" / 119";
}
function stop() {
  step++; cancelAnimationFrame(raf);
  pair.forEach(v=>v.pause()); play.textContent="Play";
}
function jump(n) {
  stop(); paint(n); pair.forEach(v=>v.currentTime=(frame+.5)/30);
}
function tick() {
  const [a,b]=pair;
  if (a.ended || b.ended) return jump(119);
  paint(Math.floor(a.currentTime*30));
  if(!b.seeking && Math.abs(a.currentTime-b.currentTime)>.05) b.currentTime=a.currentTime;
  raf=requestAnimationFrame(tick);
}
play.onclick=()=>{
  if (!pair[0].paused) return jump(Math.floor(pair[0].currentTime*30));
  if(frame===119) jump(0);
  const started=++step;
  play.textContent="Pause"; tick();
  Promise.all(pair.map(v=>v.play())).catch(()=>{
    if(started===step){ stop(); $("output").textContent="MP4 unavailable"; }
  });
};
tabs.forEach((tab,i)=>tab.onclick=()=>{
  stop(); sections.forEach((s,j)=>s.hidden=i!==j);
  tabs.forEach(b=>b.setAttribute("aria-pressed",b===tab));
  pair=[...sections[i].querySelectorAll("video")]; jump(0);
});
$("#rate").onclick=()=>{
  const slower=pair[0].playbackRate===1;
  all("video").forEach(v=>v.playbackRate=slower ? .5 : 1);
  $("#rate").textContent=slower?"0.5×":"1×";
};
$("#swap").onclick=()=>document.body.classList.toggle("swap");
$("#prev").onclick=()=>jump(frame-1);
$("#next").onclick=()=>jump(frame+1);
scrub.oninput=()=>jump(Number(scrub.value));
all("video").forEach(v=>v.onclick=()=>play.click());
document.onkeydown=e=>{
  if(e.target.matches("input")||e.altKey||e.ctrlKey||e.metaKey) return;
  if(e.key==="ArrowLeft")jump(frame-1);
  else if(e.key==="ArrowRight")jump(frame+1);
  else if(e.key===" "&&!e.target.matches("button"))play.click();
  else return;
  e.preventDefault();
};
`;
const hash = createHash("sha256").update(script).digest("base64");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; media-src data:">
<title>One principle, two products · Continuity</title>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}
*{box-sizing:border-box}body{background:#141413;color:#f6f5f1;margin:0;font:15px/1.45 Geist,sans-serif;letter-spacing:-.02em}main{width:min(92%,1450px);margin:auto}
header,nav,footer{display:flex;align-items:center;gap:8px}header{height:80px;border-bottom:1px solid #393937}
strong{font-size:21px;letter-spacing:-.05em;margin-right:auto}strong i{color:#ff835f;font-style:normal;font-weight:900;letter-spacing:-.1em;margin-right:8px}
button{color:inherit;background:#262624;border:1px solid #414140;border-radius:7px;padding:0 15px;height:40px;font:inherit;cursor:pointer}
button:hover{border-color:#ff835f}button[aria-pressed=true],#play{background:#f6f5f1;color:#141413}
h1{font-size:clamp(36px,4vw,60px);letter-spacing:-.065em;font-weight:510;margin:26px 0 0;line-height:1.13}
p{margin:8px 0 24px;color:#c0bfbc}.films{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
figure{margin:0}.swap figure:first-child{order:1}figcaption{font-size:14px;color:#cbcac6;margin-bottom:8px}figure+figure figcaption,small{color:#ff946d}
video{display:block;width:100%;aspect-ratio:16/9;background:#080808;border-radius:11px;cursor:pointer}
nav{padding:18px 0 24px;border-bottom:1px solid #393937}#play{min-width:80px}input{flex:1;min-width:40px;accent-color:#ff835f;cursor:pointer;margin:0 12px}
output{font-variant-numeric:tabular-nums;color:#c0bfbc;margin-right:12px}
footer{padding:26px 0;gap:5%;align-items:flex-start}footer>*{flex:1}footer p{font-size:14px}
small{display:block;letter-spacing:.065em;text-transform:uppercase;font-size:12px;margin-bottom:6px}
@media(max-width:750px){body{font-size:14px}header{height:64px}strong{font-size:17px}button{padding:0 10px;height:36px}.films{grid-template-columns:1fr;gap:12px}figcaption{font-size:13px;margin:0 0 4px}h1{margin-top:13px;font-size:32px}p{margin:4px 0 12px}nav{flex-wrap:wrap;padding:12px 0}output{order:5;font-size:12px}input{order:4;flex-basis:60%;margin-left:0}footer{display:block;padding:18px 0}#play{min-width:66px}}
@media(max-width:365px){nav{gap:5px}nav button{padding:0 7px;font-size:13px}#play{min-width:55px}output{margin:0}footer p{margin-top:12px}}
</style></head>
<body><main><header><strong><i>//.</i> Continuity</strong><button aria-pressed="true">Noctra</button><button aria-pressed="false">Papira</button></header>
${pairs}
<nav aria-label="Playback"><button id="play">Play</button><button id="prev" aria-label="Previous frame">←</button><button id="next" aria-label="Next frame">→</button>
<input type="range" min="0" max="119" value="0" aria-label="Both videos, frame"><output>000 / 119</output>
<button id="rate" title="Toggle half speed">1×</button><button id="swap">Swap sides</button></nav>
<footer><div><small>${esc(model.id)} · 0–3s</small>${esc(model.principle)}</div>
<p>Each pair uses the same artwork, timing and action. The director authored two camera moves. Retrieving the Tempo study selects the tracking treatment. Judge which one makes the product easier to understand.</p></footer></main>
<pre hidden>${esc(license)}</pre><script>${script}</script></body></html>`;
const output = resolve(process.argv[2] ?? "out/library-transfer.html");
if (!process.argv[2]) mkdirSync("out", { recursive: true });
writeFileSync(output, html, { flag: "wx" });
console.log(output);
