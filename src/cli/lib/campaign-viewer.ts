import { basename } from "node:path";

/** Portable viewer. Only generated file names and numeric sizes enter the page. */
export function campaignViewer(variants: { seconds: number; aspect: string; movie?: string }[]) {
  const clips = variants.flatMap(({ seconds, aspect, movie }) =>
    movie ? [{ seconds, aspect, src: basename(movie) }] : []);
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Campaign review</title>
<style>
*{box-sizing:border-box}body{margin:5vw;background:#181818;color:#f6f5f0;font:16px system-ui}
header,nav,main,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{justify-content:space-between;margin-bottom:4vw}h1{font-size:clamp(24px,3vw,54px);letter-spacing:-.05em;font-weight:500;margin:0}
button{color:inherit;background:#303030;border:none;border-radius:20px;cursor:pointer;padding:9px 18px;font:inherit}
button[aria-pressed=true],#play{background:#ff632d;color:#181818}
main{align-items:flex-start}figure{margin:0;flex:var(--ratio) 1 0;min-width:0}video{display:block;width:100%;aspect-ratio:var(--ratio);background:black;max-height:62vh}
a,footer{color:#ccc;font-size:14px}a{display:inline-block;margin-top:12px;text-underline-offset:4px}
footer{margin-top:4vw}input{flex:1;accent-color:#ff632d;min-width:80px}output{font-variant-numeric:tabular-nums}
@media(max-width:800px){main{display:grid;grid-template-columns:1fr 1fr}video{height:36vw}figure{overflow:hidden}}
</style>
<header><h1>Campaign review</h1><nav aria-label="Cut duration"></nav></header>
<main></main><footer><button id="play">Play all</button><input type="range" min="0" step="0.01" value="0" aria-label="Time">
<output></output><span>Silent · 12 fps</span></footer>
<script>
const clips=${JSON.stringify(clips).replaceAll("<", "\\u003c")};
const get=s=>document.querySelector(s), bar=get('input'), toggle=get('#play');
let videos=[];
function pause(){videos.forEach(v=>v.pause());toggle.textContent='Play all'}
function show(t){bar.value=t;get('output').textContent=Number(t).toFixed(2)+' / '+bar.max+'s'}
function select(length){
  pause();bar.max=length;show(0);
  get('main').replaceChildren();
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(b.value==length)));
  videos=clips.filter(c=>c.seconds===length).map(c=>{
    const f=document.createElement('figure'),v=document.createElement('video'),a=document.createElement('a');
    const [w,h]=c.aspect.split(':').map(Number);
    f.style.setProperty('--ratio',w/h);v.src=c.src;v.muted=true;v.playsInline=true;v.preload='auto';
    a.textContent=c.aspect+' ↗';a.href=c.src;a.target='_blank';f.append(v,a);get('main').append(f);return v;
  });
  const first=videos[0];
  first.ontimeupdate=()=>{if(first===videos[0]&&!first.paused)show(first.currentTime)};
  first.onended=()=>{if(first===videos[0]){pause();show(length)}};
}
for(const length of new Set(clips.map(c=>c.seconds))){
  const b=document.createElement('button');b.value=length;b.textContent=length+'s';b.onclick=()=>select(length);get('nav').append(b);
}
bar.oninput=()=>{pause();videos.forEach(v=>v.currentTime=Number(bar.value));show(bar.value)};
toggle.onclick=()=>{
  if(!videos[0].paused)return pause();
  toggle.textContent='Pause';
  for(const v of videos){v.currentTime=Number(bar.value)>=Number(bar.max)?0:Number(bar.value);v.play().catch(()=>{if(videos.includes(v))pause()})}
};
select(clips[0].seconds);
</script></html>`;
}
