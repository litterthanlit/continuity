import type { Anchor } from "../kit/connection.js";

interface Link {
  path: SVGPathElement;
  from: Element;
  to: Element;
  start: Anchor;
  end: Anchor;
  bend: number;
}

/** Deflect along the perpendicular. No division at coincident endpoints. */
function connectionPath(a: DOMPoint, b: DOMPoint, bend: number) {
  const x = (a.x + b.x) / 2 - 2 * bend * (b.y - a.y);
  const y = (a.y + b.y) / 2 + 2 * bend * (b.x - a.x);
  return "M" + a.x + " " + a.y + "Q" + x + " " + y + " " + b.x + " " + b.y;
}

export function connectionsIn(scene: Element, byId: Map<string, HTMLElement>) {
  const links: Link[] = [];
  for (const path of scene.querySelectorAll<SVGPathElement>("path[data-ct-connection]")) {
    const spec = JSON.parse(path.getAttribute("data-ct-connection")!);
    const from = byId.get(spec.from), to = byId.get(spec.to);
    if (!from || !to) throw Error("Missing connection endpoint.");
    links.push({ ...spec, path, from, to });
  }
  if (!links.length) return;
  return () => {
    // All reads after the last motion write. Measure each shared target once.
    const boxes = new Map<Element, DOMRect>();
    function point(el: Element, [x, y]: Anchor, inverse: DOMMatrix) {
      let box = boxes.get(el);
      if (!box) boxes.set(el, box = el.getBoundingClientRect());
      return inverse.transformPoint({ x: box.x + x * box.width, y: box.y + y * box.height });
    }
    const paths = links.map(({ path, from, to, start, end, bend }) => {
      const screen = path.getScreenCTM();
      const inverse = screen && DOMMatrix.fromMatrix(screen).inverse();
      // A zero-scale camera or a hidden scene can be singular. Clear the old stroke.
      if (!inverse || !Number.isFinite(inverse.a)) return "";
      const a = point(from, start, inverse), b = point(to, end, inverse);
      return a.x === b.x && a.y === b.y ? "" : connectionPath(a, b, bend);
    });
    links.forEach(({ path }, i) => path.setAttribute("d", paths[i]));
  };
}
