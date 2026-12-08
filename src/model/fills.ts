// Fills made with the fill tool (like Illustrator's Live Paint).
//
// Clicking inside one closed object sets that object's own fill. Clicking a
// region bounded by several objects makes a fill object (no stroke) that
// remembers a point inside it and the objects around it (`fillOf`): when
// those objects move or change shape, the fill is worked out again, so it
// keeps filling the same region. In the TikZ it's just the computed path.
import { regionAt, sample, inside, type Region } from "./region";
import { piecesToObj, toChain, type Piece } from "./trim";
import { DEFAULT_STYLE, type CurveObj, type Obj, type PathObj, type Scene, type Style, type Vec } from "./types";

export type FillObj = (PathObj | CurveObj) & { fillOf: NonNullable<PathObj["fillOf"]> };

export const isLinkedFill = (o: Obj): o is FillObj => (o.type === "path" || o.type === "curve") && !!o.fillOf;

/** A fill-only shape (made by the fill tool, linked or from an older file). */
export function isFillShape(o: Obj): o is PathObj | CurveObj {
  return (o.type === "path" || o.type === "curve") && o.closed && o.style.stroke === null && (o.style.fill !== null || !!o.style.pattern);
}

/** The closed shape (with holes) of a region, with this style. */
export function regionShape(r: Region, style: Style, id: string): PathObj | CurveObj {
  const closedShape = (pieces: Piece[]): PathObj | CurveObj => {
    const shape = piecesToObj(pieces, { id: "", type: "path", style, pts: [], closed: false } as Obj)!;
    if (shape.type === "path") return { ...shape, id, pts: shape.pts.slice(0, -1), closed: true };
    const c = shape as CurveObj;
    const last = c.nodes[c.nodes.length - 1];
    return { ...c, id, nodes: c.nodes.slice(0, -1).map((n, i) => (i === 0 ? { ...n, hin: last.hin } : n)), closed: true };
  };
  const outer = closedShape(r.pieces);
  return r.holes?.length ? { ...outer, holes: r.holes.map((h) => closedShape(h)) } : outer;
}

/** Outline of a closed object as a polygon (for "is this point inside"). */
export function outlineOf(o: Obj): Vec[] | null {
  const c = toChain(o);
  return c ? sample(c.pieces) : null;
}

export function polyArea(poly: Vec[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
  return Math.abs(a / 2);
}

/** A point well inside a polygon (the grid point farthest from its edges). */
export function deepPoint(poly: Vec[]): Vec | null {
  if (poly.length < 3) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const N = 24;
  let best: Vec | null = null;
  let bd = -1;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N; j++) {
      const q = { x: minX + ((maxX - minX) * (i + 0.5)) / (N + 1), y: minY + ((maxY - minY) * (j + 0.5)) / (N + 1) };
      if (!inside(q, poly)) continue;
      let d = Infinity;
      for (let k = 0, l = poly.length - 1; k < poly.length; l = k++) d = Math.min(d, segDist(q, poly[l], poly[k]));
      if (d > bd) [bd, best] = [d, q];
    }
  return best;
}

function segDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** A point inside the region, for finding it again later. */
function seedOf(r: Region, fallback: Vec): Vec {
  return deepPoint(sample(r.pieces)) ?? fallback;
}

/** A new fill for the region at p (linked to the objects around it). */
export function linkedFill(r: Region, p: Vec, style: Pick<Style, "fill" | "pattern">, id: string): FillObj {
  const shape = regionShape(r, { ...DEFAULT_STYLE, stroke: null, fill: style.fill, pattern: style.pattern ?? null }, id);
  return { ...shape, fillOf: { at: seedOf(r, p), ids: r.ids } } as FillObj;
}

const geomKey = (o: Obj) => JSON.stringify(o.type === "path" ? [o.pts, o.holes] : o.type === "curve" ? [o.nodes, o.holes] : null);

const centreOf = (objs: Obj[]): Vec | null => {
  const ps: Vec[] = [];
  for (const o of objs) {
    const poly = outlineOf(o);
    if (poly) ps.push(...poly);
  }
  return ps.length ? { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length } : null;
};

/** The closed objects (of `ids`) that hold the point p. With the open
 *  objects around it, this is what tells a region apart from its
 *  neighbours: the lens a∩b is "inside a and b", the rest of a is "inside a". */
function insideOf(objs: Map<string, Obj>, ids: string[], p: Vec): string[] {
  const out: string[] = [];
  for (const i of ids) {
    const o = objs.get(i);
    if (!o || !isClosedObj(o)) continue;
    const poly = outlineOf(o);
    if (poly && inside(p, poly)) out.push(i);
  }
  return out;
}
const isClosedObj = (o: Obj) => o.type === "ellipse" || ((o.type === "path" || o.type === "curve") && o.closed);

/** Work linked fills out again when the objects around them changed. A
 *  fill moved by hand (its objects stayed put) is unlinked and stays where
 *  it was put. A fill only ever goes to a region that is inside and outside
 *  the same closed objects as before, and two fills never share a region.
 *  Like Illustrator's Live Paint, a fill whose region is gone (or that one
 *  of its objects was deleted with) is dropped when the change is done
 *  (⌘Z brings both back); during a drag it's only hidden, so dragging back
 *  brings it back. When two regions merge, the fill of the larger keeps it. */
export function followFills(scene: Scene, prev: Scene | null, final: boolean, last?: Scene): Scene {
  if (!prev || !scene.objects.some(isLinkedFill)) return scene;
  const now = new Map(scene.objects.map((o) => [o.id, o]));
  const before = new Map(prev.objects.map((o) => [o.id, o]));
  const shownScene = last ?? prev;
  const shown = new Map(shownScene.objects.map((o) => [o.id, o]));
  let changed: Map<string, Obj> | null = null;
  const drop = new Set<string>();
  // Fills that found a region this time: the region's key and old area.
  const placed: { id: string; key: string; seed: Vec; poly: Vec[]; oldArea: number }[] = [];
  const lose = (f: FillObj, insideIds: string[]) => {
    if (final) drop.add(f.id);
    else (changed ??= new Map()).set(f.id, { ...f, fillOf: { ...f.fillOf, lost: { inside: insideIds } } } as Obj);
  };
  for (const f of scene.objects) {
    if (!isLinkedFill(f)) continue;
    const ids = f.fillOf.ids.filter((i) => now.has(i));
    const moved = f.fillOf.ids.some((i) => now.get(i) !== before.get(i));
    const old = before.get(f.id);
    if (!moved) {
      // The fill itself was moved or reshaped by hand: it's on its own now.
      if (final && old && geomKey(old) !== geomKey(f)) {
        const { fillOf, ...rest } = f;
        void fillOf;
        (changed ??= new Map()).set(f.id, rest as Obj);
      } else if (final && f.fillOf.lost) {
        drop.add(f.id);
      }
      continue;
    }
    // Which closed objects held it, as last shown (or when it was lost).
    const seenF = shown.get(f.id);
    const seenFill = seenF && isLinkedFill(seenF) ? seenF : f;
    const was = seenFill.fillOf.lost?.inside ?? insideOf(shown, f.fillOf.ids, seenFill.fillOf.at);
    // One of the objects around it is gone (deleted): the fill goes with it.
    if (ids.length < f.fillOf.ids.length) {
      lose(f, was);
      continue;
    }
    const around = ids.map((i) => now.get(i)!);
    // Where to look for it: where it was last found, that point carried
    // along with its objects, and well inside its current shape.
    const oldF = old && isLinkedFill(old) ? old : f;
    const cands: Vec[] = [seenFill.fillOf.at, oldF.fillOf.at, f.fillOf.at];
    const c0 = centreOf(f.fillOf.ids.map((i) => (seenFill === f ? before : shown).get(i)).filter((o): o is Obj => !!o));
    const c1 = centreOf(around);
    if (c0 && c1) cands.push({ x: seenFill.fillOf.at.x + c1.x - c0.x, y: seenFill.fillOf.at.y + c1.y - c0.y });
    for (const o of [f, oldF, seenFill]) {
      const poly = outlineOf(o);
      const d = poly && deepPoint(poly);
      if (d) cands.push(d);
    }
    const want = new Set(ids);
    const wasKey = [...was].sort().join();
    const oldPoly = outlineOf(seenFill.fillOf.lost ? oldF : seenFill);
    const oldArea = oldPoly ? polyArea(oldPoly) : 0;
    let best: { r: Region; at: Vec; seed: Vec; poly: Vec[]; score: number } | null = null;
    const seen = new Set<string>();
    for (const at of cands) {
      const k = `${at.x.toFixed(4)},${at.y.toFixed(4)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const r = regionAt(around, at);
      if (!r) continue;
      const poly = sample(r.pieces);
      const seed = deepPoint(poly) ?? at;
      // Inside and outside the same closed objects, or it's another region.
      if (insideOf(now, ids, seed).sort().join() !== wasKey) continue;
      // The same objects around it, then the size nearest to what it was.
      const common = r.ids.filter((i) => want.has(i)).length;
      const jac = common / (want.size + r.ids.length - common);
      const area = polyArea(poly);
      const score = jac * 10 - Math.abs(area - oldArea) / Math.max(oldArea, 1e-6);
      if (!best || score > best.score) best = { r, at, seed, poly, score };
    }
    if (!best) {
      lose(f, was);
      continue;
    }
    placed.push({ id: f.id, key: wasKey, seed: best.seed, poly: best.poly, oldArea });
    const shape = regionShape(best.r, f.style, f.id);
    const next = { ...f, ...shape, style: f.style, fillOf: { at: best.seed, ids: f.fillOf.ids } } as Obj;
    if (shape.type === "path") delete (next as Partial<CurveObj>).nodes;
    else delete (next as Partial<PathObj>).pts;
    if (!shape.holes) delete (next as PathObj).holes;
    (changed ??= new Map()).set(f.id, next);
  }
  // Two fills on one region (their regions merged): the larger one keeps it.
  for (const a of placed)
    for (const b of placed) {
      if (a === b || a.key !== b.key || drop.has(a.id) || drop.has(b.id)) continue;
      if (!inside(b.seed, a.poly) || !inside(a.seed, b.poly)) continue;
      const loser = a.oldArea >= b.oldArea ? b : a;
      const lf = changed!.get(loser.id) as FillObj;
      if (final) drop.add(loser.id);
      else changed!.set(loser.id, { ...lf, fillOf: { ...lf.fillOf, lost: { inside: loser.key ? loser.key.split(",") : [] } } } as Obj);
    }
  if (!changed && !drop.size) return scene;
  return { ...scene, objects: scene.objects.filter((o) => !drop.has(o.id)).map((o) => changed?.get(o.id) ?? o) };
}

/** Where a new fill for a region goes in the drawing order: in front of the
 *  fills it would otherwise be hidden behind (the objects around it that are
 *  filled, and fills under the click), else just behind the lowest object
 *  around it, so their lines stay on top. */
export function fillIndex(objects: Obj[], r: Region, p: Vec): number {
  let above = -1;
  let below = objects.length;
  objects.forEach((o, i) => {
    if (r.ids.includes(o.id)) {
      below = Math.min(below, i);
      if (o.style.fill !== null || o.style.pattern) above = Math.max(above, i);
    } else if (o.style.fill !== null || o.style.pattern) {
      const poly = (o.type === "path" || o.type === "curve" ? o.closed : o.type === "ellipse") ? outlineOf(o) : null;
      if (poly && inside(p, poly)) above = Math.max(above, i);
    }
  });
  return above >= 0 ? above + 1 : below === objects.length ? 0 : below;
}

/** An existing fill shape that is this region (same place, same size): the
 *  topmost one under p. Filling there again recolours it in place. */
export function sameFill(objects: Obj[], r: Region, p: Vec): (PathObj | CurveObj) | null {
  const area = polyArea(sample(r.pieces));
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (!isFillShape(o)) continue;
    const poly = outlineOf(o);
    if (!poly || !inside(p, poly)) continue;
    if (Math.abs(polyArea(poly) - area) <= 0.02 * Math.max(area, 0.01)) return o;
  }
  return null;
}

/** Strokes drawn again after a linked fill: the objects around it that come
 *  before it in the drawing order (and have a line). A fill placed in front
 *  of a filled object would otherwise cover the inner half of its outline;
 *  every line stays on top of every fill this way. Only their lines (no
 *  fill) are drawn again; nothing changes for drawings without linked fills. */
export function restrokesAfter(objects: Obj[], i: number): Obj[] {
  const f = objects[i];
  if (!isLinkedFill(f)) return [];
  const ids = new Set(f.fillOf.ids);
  const out: Obj[] = [];
  for (let k = 0; k < i; k++) {
    const o = objects[k];
    if (!ids.has(o.id) || o.hidden || o.style.stroke === null) continue;
    if (o.type !== "path" && o.type !== "curve" && o.type !== "ellipse") continue;
    out.push({ ...o, style: { ...o.style, fill: null, pattern: undefined, opacity: undefined }, text: undefined } as Obj);
  }
  return out;
}
