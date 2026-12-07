// The soft band shown under the mouse over a line, arrow or curve (and a
// faint box around text), so you can see what a click would pick. Shared by
// the figure editor and diagrams: give it an SVG path in world coordinates.
import { curvePathD } from "../model/curve";
import { ptToCm } from "../model/geometry";
import type { Obj } from "../model/types";
import { labelBox } from "../labels/render";

export const HOVER_COLOR = "#2f6fed";

/** A band along `d`, `px` screen pixels wider than a line of width `lineCm`. */
export function HoverBand({ d, z, lineCm = 0, px = 5, testid = "hover-band" }: { d: string; z: number; lineCm?: number; px?: number; testid?: string }) {
  return <path d={d} fill="none" stroke={HOVER_COLOR} strokeOpacity={0.28} strokeWidth={lineCm + px / z} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" data-testid={testid} />;
}

/** The outline of an object as SVG path data (world coordinates), or null. */
export function objPathD(o: Obj): string | null {
  switch (o.type) {
    case "path":
      return o.pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ") + (o.closed ? " Z" : "");
    case "curve":
      return curvePathD(o);
    case "ellipse": {
      const r = (o.rot * Math.PI) / 180;
      const P = (t: number) => ({ x: o.c.x + o.rx * Math.cos(t) * Math.cos(r) - o.ry * Math.sin(t) * Math.sin(r), y: o.c.y + o.rx * Math.cos(t) * Math.sin(r) + o.ry * Math.sin(t) * Math.cos(r) });
      return Array.from({ length: 73 }, (_, k) => P((k / 72) * 2 * Math.PI)).map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ") + " Z";
    }
    default:
      return null;
  }
}

/** The hover highlight for a figure object. */
export function ObjHover({ o, z }: { o: Obj; z: number }) {
  if (o.type === "label") {
    const b = labelBox(o);
    if (!b) return null;
    const pad = 2 / z;
    return <rect x={b.minX - pad} y={b.minY - pad} width={b.maxX - b.minX + 2 * pad} height={b.maxY - b.minY + 2 * pad} rx={2 / z} fill={HOVER_COLOR} fillOpacity={0.07} stroke={HOVER_COLOR} strokeOpacity={0.35} strokeWidth={1 / z} pointerEvents="none" data-testid="hover-band" />;
  }
  if (o.type === "point") {
    const r = (o.look === "tick" ? ptToCm(o.size * 2) : ptToCm(o.size)) + 3 / z;
    return <circle cx={o.p.x} cy={o.p.y} r={r} fill={HOVER_COLOR} fillOpacity={0.22} pointerEvents="none" data-testid="hover-band" />;
  }
  const d = objPathD(o);
  if (!d) return null;
  return <HoverBand d={d} z={z} lineCm={o.style.stroke ? ptToCm(o.style.width) : 0} />;
}
