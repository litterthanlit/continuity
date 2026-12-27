import { createHash } from "node:crypto";
import { z } from "zod";
import { nearest } from "./nearest.js";
import { firstFrame, sceneTimings, SceneSchema, strict, type Aspect, type ElementRole, type Storyboard } from "./storyboard.js";

const box = z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]);
const at = z.union([z.number(), z.string().min(1)]);
const artName = z.string().regex(/^[a-z0-9][a-z0-9_.-]*\.(svg|png|jpg|webp)$/);
const item = z.union([box, strict({
  box,
  text: z.string().optional(),
  bend: z.tuple([z.number(), z.number()]).optional(),
  layer: z.number().int().min(-1000).max(1000).optional(),
})]).nullable();
const frames = z
  .array(
    strict({
      at,
      focus: z.string().min(1).optional(),
      place: z.record(z.string(), item).optional(),
      sketch: artName.optional(),
    }).refine((f) => f.place || f.sketch, "a frame needs place or sketch"),
  )
  .min(1)
  .max(4);
const panel = strict({
  id: SceneSchema.shape.id,
  scene: SceneSchema.shape.id,
  focus: z.string().optional(),
  frames: frames.optional(),
  layouts: z.record(z.string().regex(/^(?:[1-9]\d*s )?(16:9|9:16|1:1|4:5)$/), frames).optional(),
  camera: strict({
    move: z.enum(["hold", "push", "pull", "pan", "tilt", "orbit", "handheld"]),
    to: z.string().optional(),
    why: z.string().optional(),
  }).optional(),
  sound: z.array(strict({ at, cue: z.string() })).optional(),
  question: z.string().optional(),
}).refine((p) => p.frames || Object.keys(p.layouts ?? {}).length, "a panel needs frames or layouts");
const target = z.string().regex(/^[a-z][a-z0-9-]*\.[\w-]+$/);
const note = z.string().trim().min(1).max(1000);
const asset = strict({
  kind: z.enum(["illustration", "photo", "footage", "cutout", "graphic", "ui", "model"]),
  brief: note,
  source: note.optional(),
  rights: note.optional(),
  file: z.string().regex(/^(?:assets|lib)\/(?:[\w-]+\/)*[\w-][\w.-]*$/).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine((a) => !a.sha256 || a.file, "an asset pin needs a file");
const schema = strict({
  version: z.literal(1),
  draw: z.record(target, artName).optional(),
  assets: z.record(target, asset).optional(),
  panels: z.array(panel),
});
export type BoardFile = z.infer<typeof schema>;
export type BoardPanel = z.infer<typeof panel>;
export function parseBoard(raw: unknown): { ok: true; value: BoardFile } | { ok: false; issues: string[] } {
  if (Number((raw as { version?: unknown })?.version) > 1) return { ok: false, issues: ["made by a newer Continuity; update to read it"] };
  const r = schema.safeParse(raw);
  if (!r.success) return { ok: false, issues: r.error.issues.map((i) => i.path.join(".") + ": " + i.message) };
  const seen = new Set<string>();
  for (const p of r.data.panels) {
    if (seen.has(p.id)) return { ok: false, issues: ["duplicate panel id " + p.id] };
    seen.add(p.id);
  }
  return { ok: true, value: r.data };
}

export type Box = z.infer<typeof box>;
export interface Placed {
  box: Box;
  bend?: [number, number];
  layer?: number;
  role?: ElementRole;
  key?: string;
  copy?: string;
  draw?: string;
}
export interface Pose {
  at: string | number;
  focus?: string;
  frame: number;
  time: number;
  items: Record<string, Placed>;
  sketch?: string;
}
export function plane(item: Placed) {
  return item.layer ?? Number(item.copy !== undefined);
}
export function paintOrder(pose: Pose): [string, Placed][] {
  return Object.entries(pose.items).sort(([, a], [, b]) => plane(a) - plane(b));
}
export type PanelStatus = "drawn" | "needs framing" | "rough" | "empty";
export interface ResolvedPanel {
  id: string;
  scene: string;
  shot: number;
  status: PanelStatus;
  from: number;
  to: number;
  poses: Pose[];
  rev: string | null;
  focus?: string;
  camera?: BoardPanel["camera"];
  sound: { at: string | number; frame: number; cue: string }[];
  question?: string;
  artDirection?: { id: string; kind: string; brief: string }[];
}
export interface ResolvedBoard {
  seconds?: number;
  aspect: Aspect;
  fps: number;
  frames: number;
  panels: ResolvedPanel[];
  issues: string[];
}
type Art = (file: string) => string | undefined;

function revision(p: ResolvedPanel, aspect: Aspect, art: Art, issue: (s: string) => void) {
  const image = (file?: string) => {
    if (!file) return;
    const digest = art(file);
    if (!digest) issue("missing board/art/" + file);
    return { file, digest };
  };
  const picture = {
    aspect,
    artDirection: p.artDirection,
    focus: p.focus,
    camera: p.camera && { move: p.camera.move, to: p.camera.to },
    poses: p.poses.map((f) => ({
      at: f.at,
      focus: f.focus,
      sketch: image(f.sketch),
      items: paintOrder(f).map(([id, v]) => ({ id, ...v, draw: image(v.draw) })),
    })),
  };
  const stable = JSON.stringify(picture, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
  return createHash("sha256").update(stable).digest("hex").slice(0, 8);
}

function cells(anchor: string): Box {
  const [a, b = a] = anchor.split(":");
  const x = a.charCodeAt(0) - 65,
    y = +a[1] - 1;
  return [x, y, b.charCodeAt(0) - 64 - x, +b[1] - y].map((n) => (n * 100) / 6) as Box;
}

export function resolveBoard(sb: Storyboard, board: BoardFile | undefined, o: { master: Aspect; art: Art }): ResolvedBoard {
  const { aspect, fps, campaign } = sb.format,
    seconds = campaign?.seconds;
  const timing = sceneTimings(sb);
  const panels: ResolvedPanel[] = [],
    issues: string[] = [];
  const F = (t: number) => firstFrame(t, fps);
  const ids = new Set(board?.panels.map((p) => p.id));
  sb.scenes.forEach((s, i) => {
    const { start, duration, overlapNext } = timing.scenes[i];
    const from = F(start),
      to = F(start + duration) - 1;
    const own = board?.panels.filter((p) => p.scene === s.id) ?? [];
    const elements = new Map(s.elements.map((e) => [e.id, e]));
    const known = [...elements.keys(), ...Object.keys(s.text)];
    const base = { scene: s.id, from, to, rev: null };
    const briefs = Object.entries(board?.assets ?? {})
      .filter(([key]) => key.startsWith(s.id + "."))
      .map(([key, { kind, brief }]) => ({ id: key.split(".")[1], kind, brief }));
    if (!own.length) {
      let id = s.id;
      while (ids.has(id)) id += "-shot";
      ids.add(id);
      const items = Object.fromEntries(
        s.elements
          .filter((e) => e.anchor)
          .map((e) => [
            e.id,
            {
              box: cells(e.anchor!),
              role: e.role,
              key: Object.hasOwn(s.text, e.id) ? e.id : undefined,
              copy: Object.hasOwn(s.text,e.id) ? s.text[e.id] : undefined,
            },
          ]),
      );
      const frame = Math.min(to, F(start + duration / 2)),
        rough = Object.keys(items).length > 0;
      panels.push({
        ...base,
        artDirection: briefs.length ? briefs : undefined,
        id,
        shot: panels.length + 1,
        status: rough ? "rough" : "empty",
        sound: [],
        poses: rough ? [{ at: duration / 2, frame, time: frame / fps, items }] : [],
      });
      return;
    }
    let previous = -1;
    for (const p of own) {
      const before = issues.length;
      const issue = (msg: string) => issues.push('panel "' + p.id + '": ' + msg);
      function check(id: string, kind: string, names = known) {
        if (names.includes(id)) return;
        const hint = nearest(id, names);
        issue(s.id + " has no " + kind + ' "' + id + '"' + (hint ? ' (did you mean "' + hint + '"?)' : ""));
      }
      function moment(a: string | number) {
        const beat = s.beats.find((b) => b.id === a);
        const edge = a === "start" || a === "end";
        if (edge && beat) issue("ambiguous beat " + a);
        if (!edge && typeof a === "string" && !beat)
          check(
            a,
            "beat",
            s.beats.map((b) => b.id),
          );
        const local = typeof a === "number" ? a : (beat?.at ?? 0);
        const f =
          a === "start"
            ? F(start + (timing.scenes[i - 1]?.overlapNext ?? 0))
            : a === "end"
              ? F(start + duration - overlapNext) - 1
              : F(start + local);
        if (local < 0 || f < from || f > to) issue("moment " + a + " outside " + s.id);
        return f;
      }
      if (p.focus !== undefined) check(p.focus, "focus");
      if (p.camera?.to !== undefined) check(p.camera.to, "camera.to");
      if (p.layouts?.[o.master]) issue('put these in "frames"');
      const selected = p.layouts?.[seconds + "s " + aspect] ?? p.layouts?.[aspect] ?? (aspect === o.master ? p.frames : undefined);
      const poses: Pose[] = [];
      const stack = new Map<string, Placed>();
      for (const f of selected ?? []) {
        const frame = moment(f.at);
        if (frame <= (poses.at(-1)?.frame ?? -1)) issue("pose frames must strictly increase");
        // A bend describes the incoming move alone. Inherit the destination
        // (including its layer) without modifying the preceding drawing.
        for (const [id, it] of stack) if (it.bend) stack.set(id, { ...it, bend: undefined });
        for (const [id, v] of Object.entries(f.place ?? {})) {
          check(id, "element");
          if (v === null) {
            stack.delete(id);
            continue;
          }
          const key = (!Array.isArray(v) ? v.text : undefined) ?? (Object.hasOwn(s.text, id) ? id : undefined);
          if (key !== undefined) check(key, "text key", Object.keys(s.text));
          const options = Array.isArray(v) ? undefined : v;
          if (options?.bend && !stack.has(id)) issue('bend needs "' + id + '" in the previous pose');
          stack.set(id, {
            box: Array.isArray(v) ? v : v.box,
            layer: options?.layer ?? stack.get(id)?.layer,
            bend: options?.bend,
            role: elements.get(id)?.role,
            key,
            copy: key !== undefined && Object.hasOwn(s.text,key) ? s.text[key] : undefined,
            draw: board?.draw?.[s.id + "." + id],
          });
        }
        if (f.focus !== undefined && !stack.has(f.focus)) issue('focus "' + f.focus + '" is not placed at ' + f.at);
        poses.push({ at: f.at, frame, time: frame / fps, items: Object.fromEntries(stack), sketch: f.sketch, focus: f.focus });
      }
      const first = poses[0]?.frame ?? moment((p.frames ?? Object.values(p.layouts!)[0])[0].at);
      if (first <= previous) issue("panels must begin in increasing order");
      const artDirection = briefs.filter(({ id }) =>
        !poses.length || poses.some((f) => f.sketch || Object.hasOwn(f.items, id)));
      const result: ResolvedPanel = {
        ...base,
        artDirection: artDirection.length ? artDirection : undefined,
        id: p.id,
        shot: panels.length + 1,
        poses,
        status: selected ? "drawn" : "needs framing",
        focus: p.focus,
        camera: p.camera,
        question: p.question,
        sound: (p.sound ?? []).map((c) => ({ ...c, frame: moment(c.at) })),
      };
      if (previous >= 0) {
        panels.at(-1)!.to = first - 1;
        result.from = first;
      }
      previous = first;
      if (selected) {
        const rev = revision(result, aspect, o.art, issue);
        if (issues.length === before) result.rev = rev;
      }
      panels.push(result);
    }
  });
  return { seconds, aspect, fps, frames: F(timing.duration), panels, issues: [...new Set(issues)] };
}
