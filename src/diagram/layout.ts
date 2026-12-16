// Where cells and arrows go. Each column is one empty cell (colSep) wide, or
// its widest cell plus half an empty cell when that's more: big content grows
// its column, small content never shrinks it; rows likewise. Column 0 / row 0 sit at the origin; rows go down.
// Arrows are drawn as TikZ draws a "bend left" edge between two nodes.
import type { Vec } from "../model/types";
import type { DiagArrow, DiagCell, Diagram, LabelSlot } from "./model";

export interface Size {
  w: number;
  h: number;
}

/** Sizes of compiled text (ink boxes, cm), or null while unknown. */
export interface Measure {
  cell(c: DiagCell): Size | null;
  label(a: DiagArrow, slot: LabelSlot): Size | null;
}

/** Space between a cell's text and an arrow end (≈ tikz-cd's cell inner sep). */
export const CELL_PAD = 0.2;
/** One step of tikz-cd's "shift left" (0.56ex ≈ 2.5pt), in cm. */
export const SHIFT_STEP = 0.088;
/** Degrees of bend per step of "curve". */
export const BEND_STEP = 15;
/** Gap between an arrow and a label beside it, cm. */
const LABEL_GAP = 0.08;
/** Room kept free at each side of a label along its arrow, cm. */
const LABEL_ROOM = 0.12;

const PLACEHOLDER: Size = { w: 0.35, h: 0.35 };

export interface ArrowGeom {
  /** The whole edge (cubic Bézier), before shortening. */
  bez: [Vec, Vec, Vec, Vec];
  /** The drawn part, as [t0, t1] on bez. */
  t0: number;
  t1: number;
  /** Arc length of bez (cm). */
  length: number;
  /** `dir`: the arrow's direction there (radians). `push` (cm): a side
   *  label moved further out to clear a middle label at the same place. */
  labels: { slot: LabelSlot; c: Vec; angle: number; size: Size; dir: number; push?: number }[];
}

export class Layout {
  readonly d: Diagram;
  private m: Measure;
  private colUnit = new Map<number, number>();
  private rowUnit = new Map<number, number>();
  private lo = 0;
  private hi = 0;
  private rlo = 0;
  private rhi = 0;
  private xs = new Map<number, number>();
  private ys = new Map<number, number>();
  private sizes = new Map<string, Size | null>();

  constructor(d: Diagram, m: Measure) {
    this.d = d;
    this.m = m;
    const hex = d.lattice === "hex";
    const colMax = new Map<number, number>();
    const rowMax = new Map<number, number>();
    for (const c of d.cells) {
      const s = c.text.trim() ? (m.cell(c) ?? PLACEHOLDER) : null;
      this.sizes.set(c.id, s);
      if (!s) continue;
      colMax.set(c.c, Math.max(colMax.get(c.c) ?? 0, s.w));
      rowMax.set(c.r, Math.max(rowMax.get(c.r) ?? 0, s.h));
    }
    // A cell is never smaller than an empty one (small text, a \bullet, doesn't
    // pull its neighbours in); text wider than half a cell widens it.
    for (const [c, w] of colMax) this.colUnit.set(c, Math.max(d.colSep, w + d.colSep / 2) / (hex ? 2 : 1));
    for (const [r, h] of rowMax) this.rowUnit.set(r, Math.max(d.rowSep, h + d.rowSep / 2));
    this.fitLabels();
    const cs = d.cells.map((c) => c.c);
    const rs = d.cells.map((c) => c.r);
    this.lo = Math.min(0, ...cs);
    this.hi = Math.max(0, ...cs);
    this.rlo = Math.min(0, ...rs);
    this.rhi = Math.max(0, ...rs);
    this.xs.set(0, 0);
    for (let c = 1; c <= this.hi; c++) this.xs.set(c, this.xs.get(c - 1)! + (this.cu(c - 1) + this.cu(c)) / 2);
    for (let c = -1; c >= this.lo; c--) this.xs.set(c, this.xs.get(c + 1)! - (this.cu(c + 1) + this.cu(c)) / 2);
    this.ys.set(0, 0);
    for (let r = 1; r <= this.rhi; r++) this.ys.set(r, this.ys.get(r - 1)! - (this.ru(r - 1) + this.ru(r)) / 2);
    for (let r = -1; r >= this.rlo; r--) this.ys.set(r, this.ys.get(r + 1)! + (this.ru(r + 1) + this.ru(r)) / 2);
  }

  /** A label lengthens its arrow: the columns and rows between the arrow's
   *  ends grow until the line shown (not counting the gaps at its ends) is as
   *  long as the widest label along it, plus a little room. Arrows keep the
   *  direction the grid gives them (bends and shifts don't matter here). */
  private fitLabels() {
    const d = this.d;
    const hex = d.lattice === "hex";
    const colW = hex ? d.colSep / 2 : d.colSep;
    for (const a of d.arrows) {
      const A = d.cells.find((c) => c.id === a.from);
      const B = d.cells.find((c) => c.id === a.to);
      if (!A || !B || A === B || (A.r === B.r && A.c === B.c)) continue;
      // The direction as the cells sit now (the current column and row sizes).
      let dx = 0;
      let dy = 0;
      const [c0, c1] = A.c < B.c ? [A.c, B.c] : [B.c, A.c];
      const [r0, r1] = A.r < B.r ? [A.r, B.r] : [B.r, A.r];
      for (let k = c0; k < c1; k++) dx += (this.cu(k) + this.cu(k + 1)) / 2;
      for (let k = r0; k < r1; k++) dy += (this.ru(k) + this.ru(k + 1)) / 2;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      const ux = dx / len;
      const uy = dy / len;
      let need = 0;
      for (const slot of ["left", "mid", "right"] as LabelSlot[]) {
        const l = a.labels[slot];
        if (!l || !l.text.trim()) continue;
        const sz = this.m.label(a, slot);
        if (!sz) continue;
        // How much of the arrow the label covers: its width, or (upright) its box seen along the arrow.
        const along = l.along ? sz.w : Math.abs(ux) * sz.w + Math.abs(uy) * sz.h;
        need = Math.max(need, along + (slot === "mid" ? 2 * LABEL_ROOM : LABEL_ROOM));
      }
      if (!need) continue;
      const reach = (c: DiagCell) => {
        const s = this.sizes.get(c.id) ?? { w: 0, h: 0 };
        const hw = s.w / 2 + CELL_PAD;
        const hh = s.h / 2 + CELL_PAD;
        return Math.min(Math.abs(ux) > 1e-9 ? hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-9 ? hh / Math.abs(uy) : Infinity);
      };
      const want = need + reach(A) + reach(B);
      if (want <= len) continue;
      const scale = want / len;
      // Grow the columns / rows spanned so the centres end up `want` apart.
      if (c1 > c0 && dx * scale - dx > 1e-9) this.grow(this.colUnit, c0, c1, dx * scale - dx, colW);
      if (r1 > r0 && dy * scale - dy > 1e-9) this.grow(this.rowUnit, r0, r1, dy * scale - dy, d.rowSep);
    }
  }

  /** Widen units lo..hi by `extra` in all (the centres between them move apart by `extra`). */
  private grow(units: Map<number, number>, lo: number, hi: number, extra: number, base: number) {
    const n = hi - lo;
    for (let k = lo; k <= hi; k++) units.set(k, (units.get(k) ?? base) + extra / n);
  }

  /** Width given to column c (a half column on the hexagonal lattice). */
  cu(c: number) {
    return this.colUnit.get(c) ?? (this.d.lattice === "hex" ? this.d.colSep / 2 : this.d.colSep);
  }
  ru(r: number) {
    return this.rowUnit.get(r) ?? this.d.rowSep;
  }

  /** Centre x of column c. */
  x(c: number): number {
    const v = this.xs.get(c);
    if (v !== undefined) return v;
    if (c > this.hi) return this.xs.get(this.hi)! + this.cu(this.hi) / 2 + (c - this.hi - 0.5) * this.cu(c);
    return this.xs.get(this.lo)! - this.cu(this.lo) / 2 - (this.lo - c - 0.5) * this.cu(c);
  }
  /** Centre y of row r (rows go down). */
  y(r: number): number {
    const v = this.ys.get(r);
    if (v !== undefined) return v;
    if (r > this.rhi) return this.ys.get(this.rhi)! - this.ru(this.rhi) / 2 - (r - this.rhi - 0.5) * this.ru(r);
    return this.ys.get(this.rlo)! + this.ru(this.rlo) / 2 + (this.rlo - r - 0.5) * this.ru(r);
  }

  centre(c: { r: number; c: number }): Vec {
    return { x: this.x(c.c), y: this.y(c.r) };
  }

  /** The whole cell: a column wide (two half columns on the hexagonal lattice) and a row tall. */
  cellRect(r: number, c: number): { minX: number; maxX: number; minY: number; maxY: number } {
    const hex = this.d.lattice === "hex";
    const w = hex ? this.cu(c) * 2 : this.cu(c);
    const h = this.ru(r);
    const p = { x: this.x(c), y: this.y(r) };
    return { minX: p.x - w / 2, maxX: p.x + w / 2, minY: p.y - h / 2, maxY: p.y + h / 2 };
  }

  /** The column edge nearest to x (on the hexagonal lattice: a hexagon's side). */
  colEdgeNear(x: number): number {
    const hex = this.d.lattice === "hex";
    const step = hex ? this.d.colSep / 2 : this.d.colSep;
    const c0 = Math.round(x / step);
    let best = Infinity;
    for (let c = c0 - 40; c <= c0 + 40; c++) {
      const e = hex ? this.x(c) : this.x(c) - this.cu(c) / 2;
      if (Math.abs(e - x) < Math.abs(best - x)) best = e;
    }
    return best;
  }

  /** The bottom edge of the lowest row in use (row 0 when empty). */
  bottomEdge(): number {
    const r = Math.max(0, ...this.d.cells.map((c) => c.r));
    return this.y(r) - this.ru(r) / 2;
  }

  /** The size of a cell's text (null: empty). */
  textSize(cell: DiagCell): Size | null {
    return this.sizes.get(cell.id) ?? null;
  }

  /** The inner part of a cell, around its text: dragging from here makes an
   *  arrow; the rest of the cell moves it. */
  inner(r: number, c: number, cell?: DiagCell): { minX: number; maxX: number; minY: number; maxY: number } {
    const R = this.cellRect(r, c);
    const p = { x: (R.minX + R.maxX) / 2, y: (R.minY + R.maxY) / 2 };
    const s = cell ? this.textSize(cell) : null;
    // A square: around the text (a little more for tiny text); an empty cell:
    // its middle. Never more than 0.4 of the cell's shorter side.
    const small = Math.min(R.maxX - R.minX, R.maxY - R.minY);
    const h = Math.min(small * 0.4, s ? Math.max(Math.max(s.w, s.h) / 2 + 0.15, 0.32) : small * 0.34);
    return { minX: p.x - h, maxX: p.x + h, minY: p.y - h, maxY: p.y + h };
  }

  /** The (row, column) of the cell nearest to a point. */
  rcAt(p: Vec): { r: number; c: number } {
    let r = Math.round(-p.y / this.d.rowSep);
    for (let k = 0; k < 4; k++) {
      // Step towards the row whose band holds p.
      if (p.y > this.y(r) + this.ru(r) / 2) r--;
      else if (p.y < this.y(r) - this.ru(r) / 2) r++;
      else break;
    }
    const step = this.d.lattice === "hex" ? this.d.colSep / 2 : this.d.colSep;
    let c = Math.round(p.x / step);
    for (let k = 0; k < 6; k++) {
      if (p.x < this.x(c) - this.cu(c) / 2) c--;
      else if (p.x > this.x(c) + this.cu(c) / 2) c++;
      else break;
    }
    if (this.d.lattice === "hex") {
      // The hexagon (as drawn, hexCorners) that holds p: one of the cells
      // around this row band and half column.
      const base = ((r + c) % 2 + 2) % 2 ? [[r, c - 1], [r, c + 1]] : [[r, c]];
      const cands: [number, number][] = [];
      for (const [r0, c0] of base) for (const [dr, dc] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, -2], [0, 2]]) cands.push([r0 + dr, c0 + dc]);
      const hit = cands.find(([rr, cc]) => inPolygon(p, this.hexCorners(rr, cc)));
      if (hit) [r, c] = hit;
      else {
        let best = Infinity;
        for (const [rr, cc] of cands) {
          const d2 = (p.x - this.x(cc)) ** 2 + (p.y - this.y(rr)) ** 2;
          if (d2 < best) [best, r, c] = [d2, rr, cc];
        }
      }
    }
    return { r: r || 0, c: c || 0 }; // no -0
  }

  /** The hexagon of cell (r, c) on the hexagonal lattice: top, upper right,
   *  lower right, bottom, lower left, upper left. Neighbouring hexagons share
   *  their corners exactly, so together they tile the plane (regular
   *  hexagons when the row height is √3/2 of the column width). */
  hexCorners(r: number, c: number): Vec[] {
    const x = this.x(c), y = this.y(r);
    const up = this.y(r - 1) - y, dn = this.y(r + 1) - y;
    return [
      { x, y: y + (2 * up) / 3 },
      { x: this.x(c + 1), y: y + up / 3 },
      { x: this.x(c + 1), y: y + dn / 3 },
      { x, y: y + (2 * dn) / 3 },
      { x: this.x(c - 1), y: y + dn / 3 },
      { x: this.x(c - 1), y: y + up / 3 },
    ];
  }

  /** Half sizes of the box an arrow stops at. */
  private endBox(cell: DiagCell): Size {
    const s = this.textSize(cell);
    return { w: (s?.w ?? 0) / 2 + CELL_PAD, h: (s?.h ?? 0) / 2 + CELL_PAD };
  }

  arrow(a: DiagArrow): ArrowGeom | null {
    const A = this.d.cells.find((c) => c.id === a.from);
    const B = this.d.cells.find((c) => c.id === a.to);
    if (!A || !B || A === B) return null;
    const pa = this.centre(A);
    const pb = this.centre(B);
    const th = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const n = { x: -Math.sin(th), y: Math.cos(th) };
    const sh = -a.offset * SHIFT_STEP; // positive offset: to the right
    const pa2 = { x: pa.x + n.x * sh, y: pa.y + n.y * sh };
    const pb2 = { x: pb.x + n.x * sh, y: pb.y + n.y * sh };
    const beta = (a.curve * BEND_STEP * Math.PI) / 180;
    const u = { x: Math.cos(th + beta), y: Math.sin(th + beta) };
    const v = { x: Math.cos(th + Math.PI - beta), y: Math.sin(th + Math.PI - beta) };
    const p0 = exitPoint(pa, this.endBox(A), pa2, u);
    const p3 = exitPoint(pb, this.endBox(B), pb2, v);
    const L = Math.hypot(p3.x - p0.x, p3.y - p0.y) * 0.3915;
    const bez: [Vec, Vec, Vec, Vec] = [p0, { x: p0.x + u.x * L, y: p0.y + u.y * L }, { x: p3.x + v.x * L, y: p3.y + v.y * L }, p3];
    const length = bezLength(bez);
    const t0 = tAtLength(bez, (a.shorten[0] / 100) * length);
    const t1 = tAtLength(bez, (a.shorten[1] / 100) * length);
    const labels: ArrowGeom["labels"] = [];
    for (const slot of ["left", "mid", "right"] as LabelSlot[]) {
      const l = a.labels[slot];
      if (!l || !l.text.trim()) continue;
      const t = (l.pos ?? a.pos) / 100;
      const P = bezPoint(bez, t);
      const T = bezTangent(bez, t);
      const tl = Math.hypot(T.x, T.y) || 1;
      const tu = { x: T.x / tl, y: T.y / tl };
      const nl = { x: -tu.y, y: tu.x };
      const dir = Math.atan2(tu.y, tu.x);
      let ang = (dir * 180) / Math.PI;
      if (ang > 90.001) ang -= 180;
      if (ang <= -90) ang += 180;
      const size = this.m.label(a, slot) ?? { w: 0.25, h: 0.25 };
      if (slot === "mid") {
        labels.push({ slot, c: P, angle: l.along ? ang : 0, size, dir });
        continue;
      }
      const side = slot === "left" ? 1 : -1;
      const e = l.along ? size.h / 2 : Math.abs(nl.x) * (size.w / 2) + Math.abs(nl.y) * (size.h / 2);
      // A middle label at (nearly) the same place: clear it.
      const m = a.labels.mid;
      let push = 0;
      if (m?.text.trim() && Math.abs((m.pos ?? a.pos) - (l.pos ?? a.pos)) < 15) {
        const ms = this.m.label(a, "mid") ?? { w: 0.25, h: 0.25 };
        push = round3(m.along ? ms.h / 2 : Math.abs(nl.x) * (ms.w / 2) + Math.abs(nl.y) * (ms.h / 2));
      }
      const k = side * (e + LABEL_GAP + push);
      labels.push({ slot, c: { x: P.x + nl.x * k, y: P.y + nl.y * k }, angle: l.along ? ang : 0, size, dir, ...(push ? { push } : {}) });
    }
    return { bez, t0, t1, length, labels };
  }

  /** Box around everything (cells' text and arrows), or null when empty. */
  box(): { minX: number; maxX: number; minY: number; maxY: number } | null {
    let b: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
    const add = (x: number, y: number) => {
      if (!b) b = { minX: x, maxX: x, minY: y, maxY: y };
      else b = { minX: Math.min(b.minX, x), maxX: Math.max(b.maxX, x), minY: Math.min(b.minY, y), maxY: Math.max(b.maxY, y) };
    };
    for (const c of this.d.cells) {
      const p = this.centre(c);
      const s = this.textSize(c) ?? { w: 0, h: 0 };
      add(p.x - s.w / 2, p.y - s.h / 2);
      add(p.x + s.w / 2, p.y + s.h / 2);
    }
    for (const a of this.d.arrows) {
      const g = this.arrow(a);
      if (!g) continue;
      for (let i = 0; i <= 8; i++) {
        const q = bezPoint(g.bez, i / 8);
        add(q.x, q.y);
      }
    }
    return b;
  }
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** From o (inside the box of half size s around c), along u, to the box's edge. */
function exitPoint(c: Vec, s: Size, o: Vec, u: Vec): Vec {
  let t = Infinity;
  if (Math.abs(u.x) > 1e-9) t = Math.min(t, ((u.x > 0 ? c.x + s.w : c.x - s.w) - o.x) / u.x);
  if (Math.abs(u.y) > 1e-9) t = Math.min(t, ((u.y > 0 ? c.y + s.h : c.y - s.h) - o.y) / u.y);
  if (!isFinite(t) || t < 0) t = 0;
  return { x: o.x + u.x * t, y: o.y + u.y * t };
}

export function bezPoint(b: [Vec, Vec, Vec, Vec], t: number): Vec {
  const s = 1 - t;
  const a = s * s * s, c = 3 * s * s * t, d = 3 * s * t * t, e = t * t * t;
  return { x: a * b[0].x + c * b[1].x + d * b[2].x + e * b[3].x, y: a * b[0].y + c * b[1].y + d * b[2].y + e * b[3].y };
}

export function bezTangent(b: [Vec, Vec, Vec, Vec], t: number): Vec {
  const s = 1 - t;
  const f = (k: "x" | "y") => 3 * s * s * (b[1][k] - b[0][k]) + 6 * s * t * (b[2][k] - b[1][k]) + 3 * t * t * (b[3][k] - b[2][k]);
  const T = { x: f("x"), y: f("y") };
  if (Math.hypot(T.x, T.y) > 1e-9) return T;
  return { x: b[3].x - b[0].x, y: b[3].y - b[0].y };
}

const N = 64;
export function bezLength(b: [Vec, Vec, Vec, Vec]): number {
  let l = 0;
  let p = b[0];
  for (let i = 1; i <= N; i++) {
    const q = bezPoint(b, i / N);
    l += Math.hypot(q.x - p.x, q.y - p.y);
    p = q;
  }
  return l;
}

export function tAtLength(b: [Vec, Vec, Vec, Vec], target: number): number {
  if (target <= 0) return 0;
  let l = 0;
  let p = b[0];
  for (let i = 1; i <= N; i++) {
    const q = bezPoint(b, i / N);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (l + d >= target) return (i - 1 + (d > 0 ? (target - l) / d : 0)) / N;
    l += d;
    p = q;
  }
  return 1;
}

/** The part of a cubic between t0 and t1 (de Casteljau). */
export function bezSlice(b: [Vec, Vec, Vec, Vec], t0: number, t1: number): [Vec, Vec, Vec, Vec] {
  const split = (c: [Vec, Vec, Vec, Vec], t: number): [[Vec, Vec, Vec, Vec], [Vec, Vec, Vec, Vec]] => {
    const l = (p: Vec, q: Vec) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    const a = l(c[0], c[1]), bb = l(c[1], c[2]), cc = l(c[2], c[3]);
    const d = l(a, bb), e = l(bb, cc);
    const f = l(d, e);
    return [[c[0], a, d, f], [f, e, cc, c[3]]];
  };
  let right = t0 > 0 ? split(b, t0)[1] : b;
  if (t1 < 1) right = split(right, (t1 - t0) / (1 - t0 || 1))[0];
  return right;
}

function inPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
