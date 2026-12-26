/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import { Stage, type SceneDefinition } from "../index.js";
import { paintOrder, type Pose, type Placed } from "../spec/board.js";

export const DRAW_VERSION = 1;

export function fitText(copy: string, w: number, h: number) {
  let best = { size: 0, lines: 1 };
  for (let lines = 1; lines <= 4; lines++) {
    const size = Math.min(h / (lines * 1.08), (w * lines) / (Math.max(1, Array.from(copy).length) * 0.5));
    if (size > best.size) best = { size, lines };
  }
  return best;
}

export function poseFontSize(text: string, width: number, height: number, pill: boolean) {
  return fitText(text, width * (pill ? 0.76 : 0.94), height * (pill ? 0.58 : 0.93)).size;
}

export function drawSketch(src: string) {
  return (
    <img data-layout-ignore src={src} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
  );
}

export function drawItem(
  id: string,
  { box: [x, y, w, h], role, copy, draw }: Placed,
  size: { width: number; height: number },
  art: (file: string) => string,
) {
  const width = (w * size.width) / 100,
    height = (h * size.height) / 100;
  const style = { position: "absolute", left: (x * size.width) / 100, top: (y * size.height) / 100, width, height } as const;
  const muted = role === "label" || role === "body" || role === "caption",
    pill = role === "cta";
  const text = copy ?? (!draw && w >= 12 ? id : "");
  const fontSize = poseFontSize(text, width, height, pill);
  return (
    <div key={id} data-layout-ignore style={style}>
      {draw && <img src={art(draw)} style={{ position: "absolute", inset: 0, width, height, objectFit: "fill" }} />}
      {!draw && copy === undefined ? (
        <div
          class="bg-surface-1 shadow-hairline text-fg-muted"
          style={{
            ...style,
            left: 0,
            top: 0,
            borderRadius: 18,
            display: "grid",
            placeItems: "center",
            fontSize: Math.min(32, fontSize),
            overflow: "hidden",
          }}
        >
          {text}
        </div>
      ) : (
        copy !== undefined && (
          <div
            class={pill ? "bg-accent text-accent-fg" : muted ? "text-fg-muted" : "text-fg"}
            style={{
              position: "relative",
              height,
              display: "flex",
              alignItems: "center",
              justifyContent: pill ? "center" : "start",
              borderRadius: pill ? height : 0,
              fontFamily: "Geist, sans-serif",
              fontWeight: role === "label" ? 600 : muted ? 400 : 500,
              fontSize,
              lineHeight: 1.04,
              letterSpacing: "-.04em",
              overflowWrap: "anywhere",
            }}
          >
            {text}
          </div>
        )
      )}
    </div>
  );
}

export function drawPose(pose: Pose, size: { width: number; height: number }, art: (file: string) => string): SceneDefinition {
  return {
    view: () => (
      <Stage bg="solid">
        {pose.sketch && drawSketch(art(pose.sketch))}
        {paintOrder(pose).map(([id, item]) => drawItem(id, item, size, art))}
      </Stage>
    ),
  };
}
