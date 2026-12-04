// Selecting by dragging a region (a box or a hand-drawn loop): the objects
// lying entirely inside it, and, when none does, the pieces (components) of
// the one object the region takes a piece of.
import { components } from "./parts";
import { chainPoint, toChain } from "./trim";
import { geomBox, insideBox, type Box } from "./geometry";
import type { Obj, Vec } from "./types";

/** Is p inside the closed loop? (even-odd rule) */
export function inPolygon(p: Vec, poly: Vec[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

export type Region = { box: Box } | { loop: Vec[] };

const has = (r: Region, p: Vec) => ("box" in r ? p.x >= r.box.minX && p.x <= r.box.maxX && p.y >= r.box.minY && p.y <= r.box.maxY : inPolygon(p, r.loop));

/** Points along a stretch of an object's chain. */
function samples(o: Obj, s0: number, s1: number): Vec[] | null {
  const chain = toChain(o);
  if (!chain) return null;
  const n = chain.pieces.length;
  const out: Vec[] = [];
  const steps = Math.max(2, Math.ceil((s1 - s0) * 4));
  for (let k = 0; k <= steps; k++) {
    let s = s0 + ((s1 - s0) * k) / steps;
    if (chain.closed) s = ((s % n) + n) % n;
    else s = Math.max(0, Math.min(n, s));
    out.push(chainPoint(chain, s));
  }
  return out;
}

/** Does the object lie entirely inside the region? */
export function insideRegion(o: Obj, r: Region, lbox?: (o: Obj) => Box | null): boolean {
  if ("box" in r) return insideBox(o, r.box, lbox);
  if (o.type === "point") return inPolygon(o.p, r.loop);
  if (o.type === "label") {
    const b = lbox?.(o);
    if (!b) return inPolygon(o.p, r.loop);
    return [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].every((p) => inPolygon(p, r.loop));
  }
  const chain = toChain(o);
  const pts = chain ? samples(o, 0, chain.pieces.length) : null;
  if (pts) return pts.every((p) => inPolygon(p, r.loop));
  const b = geomBox(o);
  return !!b && [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }].every((p) => inPolygon(p, r.loop));
}

/** The object whose pieces the region takes, with the pieces (chain
 *  parameters, as the style panel names them). Only when it takes some but
 *  not all of them; the object with most pieces taken wins. */
export function piecesInRegion(objects: Obj[], r: Region): { id: string; ats: number[] } | null {
  let best: { id: string; ats: number[] } | null = null;
  for (const o of objects) {
    if (o.hidden || (o.type !== "path" && o.type !== "curve" && o.type !== "ellipse")) continue;
    const { chain, comps } = components(o, objects);
    if (!chain || comps.length < 2) continue;
    const n = chain.pieces.length;
    const ats: number[] = [];
    for (const c of comps) {
      const pts = samples(o, c.s0, c.s1);
      if (pts && pts.every((p) => has(r, p))) ats.push(c.mid % n);
    }
    if (ats.length > 0 && ats.length < comps.length && (!best || ats.length >= best.ats.length)) best = { id: o.id, ats };
  }
  return best;
}
