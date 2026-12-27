import { readFileSync } from "node:fs";
import { resolveDep } from "../../paths.js";
import { type Pose, type ResolvedBoard, type ResolvedPanel, paintOrder, plane } from "../../spec/board.js";
import { ASPECTS, type Aspect } from "../../spec/storyboard.js";
import { campaignFrame } from "../../spec/campaign.js";

export interface PanelPicture extends ResolvedPanel {
  picture: string;
  images: string[];
  builtFrame?: number;
}
type Page = Pick<ResolvedBoard, "aspect" | "fps" | "frames" | "seconds"> & { title: string; panels: PanelPicture[] };
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const seconds = (n: number) => Number(n.toFixed(3)) + " seconds";

function overlay(aspect: Aspect, cut: boolean, pose?: Pose, prev?: Pose) {
  const { width: w, height: h } = ASPECTS[aspect];
  const safe = cut || aspect === "9:16" ? campaignFrame(aspect) : { left: w * 0.05, top: h * 0.05, width: w * 0.9, height: h * 0.9 };
  const moves: string[] = [],
    arrows: string[] = [];
  if (pose?.focus) {
    moves.push("Focus on " + esc(pose.focus));
    const [x, y, b, d] = pose.items[pose.focus].box;
    arrows.push(`<rect x="${x*w/100}" y="${y*h/100}" width="${b*w/100}" height="${d*h/100}" rx="14" stroke-width="5"/>`);
  }
  if (pose && Object.values(pose.items).some((it) => it.layer !== undefined))
    moves.push("Back to front · " + paintOrder(pose).map(([id]) => esc(id)).join(" → "));
  if (prev && pose)
    for (const [
      id,
      {
        box: [x, y, b, d],
        bend,
      },
    ] of paintOrder(pose)) {
      if (!Object.hasOwn(prev.items, id)) continue;
      const [u, v, a, c] = prev.items[id].box;
      const x1 = u + a / 2,
        y1 = v + c / 2,
        x2 = x + b / 2,
        y2 = y + d / 2,
        dx = x2 - x1,
        dy = y2 - y1;
      if (plane(prev.items[id]) !== plane(pose.items[id]))
        moves.push(esc(id) + (plane(prev.items[id]) < plane(pose.items[id]) ? " comes forward" : " moves back"));
      if (Math.hypot(dx, dy) <= 2 && !bend) continue;
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      moves.push(esc(id) + (bend ? (dx || dy ? " curves " + dir : " arcs back") : " moves " + dir));
      const cx = (x1 + x2) / 2 + 2 * (bend?.[0] ?? 0);
      const cy = (y1 + y2) / 2 + 2 * (bend?.[1] ?? 0);
      const angle = (Math.atan2((y2 - cy) * h, (x2 - cx) * w) * 180) / Math.PI;
      const end = `${(x2*w)/100} ${(y2*h)/100}`;
      const curve = bend ? `Q${cx*w/100} ${cy*h/100} ` : "L";
      arrows.push(`<path d="M${(x1*w)/100} ${(y1*h)/100} ${curve}${end}"/><path transform="translate(${end}) rotate(${angle})" d="M-32 -19 L0 0 -32 19"/>`);
    }
  const svg = `<svg class="notes" aria-hidden="true" viewBox="0 0 ${w} ${h}">
    <rect x="${safe.left}" y="${safe.top}" width="${safe.width}" height="${safe.height}" fill="none" stroke="currentColor" stroke-dasharray="14 14" stroke-width="3"/>
    <g stroke="#296aff" fill="none" stroke-linecap="round" stroke-width="9">${arrows.join("")}</g></svg>`;
  return {moves,svg};
}

export function boardPage(o: Page) {
  const { frames, aspect, fps, panels } = o;
  const title = esc(o.title);
  const font = readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64");
  function article(p: PanelPicture) {
    const { camera } = p;
    const status = p.status === "needs framing" && p.images.length ? "Needs framing · " + p.picture : p.picture;
    const notes = [
      p.focus && "Focus on " + p.focus,
      camera && ["Camera", camera.move, camera.to && "to " + camera.to, camera.why && "· " + camera.why].filter(Boolean).join(" "),
      ...(p.artDirection ?? []).map(({ id, kind, brief }) => id + " · " + kind + " · " + brief),
      ...p.sound.map((c) => c.cue + " · " + c.at + " (" + (c.frame / fps).toFixed(2) + "s)"),
    ]
      .filter((s): s is string => !!s)
      .map((s) => "<p>" + esc(s) + "</p>");
    const figures = p.images.map((image, i) => {
      const pose = p.builtFrame === undefined ? p.poses[i] : undefined;
      const frame = p.builtFrame ?? pose!.frame;
      const alt = pose
        ? paintOrder(pose)
            .map(([, v]) => v.copy)
            .filter(Boolean)
            .join(", ") || p.id
        : "Built frame of " + p.scene;
      const { svg, moves } = overlay(aspect, !!o.seconds, pose, p.poses[i - 1]);
      const label = esc(String(pose?.at ?? p.picture));
      return `<figure><div><img src="${esc(image)}" alt="${esc(alt)}">${svg}</div>
        <figcaption><span>${label}</span> · ${(frame/fps).toFixed(3)}s · f${frame}</figcaption>
        <div class="notes">${moves.join(" · ")}</div></figure>`;
    });
    const version = p.rev ? `<span class="notes">, version ${esc(p.rev)}</span>` : "";
    const question = p.question ? `<strong>${esc(p.question)}</strong>` : "";
    const pictures = figures.join("") || `<div class="empty">${esc(p.picture)}</div>`;
    return `<article><aside><small>Shot ${String(p.shot).padStart(2, "0")}</small>
      <h2>${esc(p.id.replaceAll("-", " "))}</h2>
      <p>Frames ${p.from}–${p.to}, ${seconds((p.to-p.from+1)/fps)}${version}</p>
      <div class="notes"><b>${esc(status)}</b>${notes.join("")}${question}</div>
      </aside><section>${pictures}</section></article>`;
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Storyboard</title><style>
@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}
*{box-sizing:border-box}body{--paper:#fafaf9;--ink:#191918;--dim:#595955;--line:#d7d7d2;--accent:#164bbc;background:var(--paper);color:var(--ink);font:16px/1.5 Geist,sans-serif;margin:0 auto;padding:clamp(20px,4vw,70px);max-width:1800px;overflow-wrap:anywhere}
@media(prefers-color-scheme:dark){body{--paper:#161615;--ink:#fafaf9;--dim:#c2c2bd;--line:#444440;--accent:#9dc1ff}}
header,article,section,nav{display:flex;gap:24px}header{justify-content:space-between;align-items:end;padding-bottom:38px;flex-wrap:wrap}
small,b{font-size:14px;color:var(--accent);font-weight:550}small{text-transform:uppercase;letter-spacing:.1em}
h1,h2{font-weight:500;line-height:1.08;letter-spacing:-.05em;margin:8px 0}h1{font-size:clamp(38px,5vw,76px)}h2{font-size:30px}h2:first-letter{text-transform:uppercase}
p,figcaption,figure .notes{color:var(--dim);margin:7px 0}strong{display:block;font-weight:500;margin-top:18px}
nav{gap:8px}button{border:1px solid var(--line);border-radius:24px;padding:8px 18px;font:inherit;color:inherit;background:transparent;cursor:pointer}
button[aria-pressed=true]{color:var(--paper);background:var(--ink)}button:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
article{border-top:1px solid var(--line);padding:36px 0;gap:4%}aside{width:21%}section{width:75%;flex-wrap:wrap}
figure{margin:0;flex:1 1 36%;min-width:0;max-width:${aspect === "16:9" ? "100%" : "440px"}}
figure>div:first-child{position:relative}img{display:block;width:100%;border-radius:8px;outline:1px solid var(--line)}
svg{position:absolute;inset:0;width:100%;height:100%;color:#888;filter:drop-shadow(0 1px 2px #fff9)}
figcaption,figure .notes{font-size:14px;font-variant-numeric:tabular-nums}figcaption span{color:var(--ink);font-weight:500}
.empty{border:1px dashed var(--line);width:100%;display:grid;place-items:center;min-height:180px;color:var(--dim)}
.clean .notes{display:none}.phone figure{flex:0 1 390px;max-width:100%}
@media(max-width:700px){article,section{display:block}aside,section,figure{width:100%;max-width:100%;margin-bottom:20px}.phone figure{width:min(390px,100%)}}
</style><body><header><div><small>Storyboard · ${o.seconds ? o.seconds + "s cut" : "Film"}</small><h1>${title}</h1>
<p>${esc(aspect)} · ${seconds(frames / fps)} · ${fps} fps · ${panels.length} shots</p></div>
<nav><button aria-pressed="true" id="clean">Notes</button><button aria-pressed="false" id="phone">Phone width</button></nav></header>
${panels.map(article).join("")}
<script>for(const b of document.querySelectorAll("button")) b.onclick=()=>{document.body.classList.toggle(b.id);b.setAttribute("aria-pressed",String(b.getAttribute("aria-pressed")!=="true"))}</script></body></html>`;
}
