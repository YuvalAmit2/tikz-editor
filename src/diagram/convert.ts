// Turning a diagram into a figure and back (the Diagram / Figure button):
// the same document, in the same tab and file.
//
// Diagram → figure tags every object it makes with what it was (`diag`), so
// figure → diagram gives back the same cells and arrows (curved ones, labels
// on every side, wide cells), with whatever was changed in the figure
// (moved cells, edited text, colours). Figures drawn by hand go by shape:
// text at the ends of lines becomes cells, text beside a line its labels.
import { DEFAULT_STYLE, newId, type CurveObj, type DiagTag, type LabelObj, type Obj, type PathObj, type Style, type Tip, type Vec } from "../model/types";
import { labelBox } from "../labels/render";
import { BEND_STEP, bezSlice, type Layout } from "./layout";
import { DEFAULT_ARROW_STYLE, emptyDiagram, labelMathStyle, round2, type DiagArrow, type DiagCell, type DiagLabel, type Diagram, type DLine, type DTip, type LabelSlot } from "./model";
import { arrowLabel, cellLabel, layoutOf } from "./labels";

/** A diagram drawn as a figure: cells become text, arrows become lines
 *  with the same ends, and arrow labels become text beside them. */
export function diagramToFigure(d: Diagram, L: Layout): Obj[] {
  const out: Obj[] = [];
  const grid = { lattice: d.lattice, colSep: d.colSep, rowSep: d.rowSep, font: d.font };
  for (const c of d.cells) {
    if (!c.text.trim()) continue;
    const lab = cellLabel(d, c, L.centre(c));
    out.push({ ...lab, id: newId(), diag: { cell: c, grid, at: lab.p, text: lab.text } });
  }
  for (const a of d.arrows) {
    const g = L.arrow(a);
    if (!g) continue;
    const [p0, c1, c2, p3] = bezSlice(g.bez, g.t0, g.t1);
    const style: Style = { ...DEFAULT_STYLE, stroke: a.style.color, width: a.style.width, dash: a.style.line === "dashed" ? "dashed" : a.style.line === "dotted" ? "dotted" : "solid", ...(a.style.line === "squiggly" ? { wave: "snake" as const } : {}), ...ends(a) };
    const straight = a.curve === 0;
    const tag: DiagTag = { arrow: a };
    const line: PathObj | CurveObj = straight
      ? { id: newId(), type: "path", style, pts: [p0, p3], closed: false, diag: tag }
      : { id: newId(), type: "curve", style, closed: false, nodes: [{ p: p0, mode: "manual", hin: { x: 0, y: 0 }, hout: sub(c1, p0) }, { p: p3, mode: "manual", hin: sub(c2, p3), hout: { x: 0, y: 0 } }], diag: tag };
    out.push(line);
    for (const l of g.labels) {
      const lab = arrowLabel(d, a, l.slot, l.c);
      out.push({ ...lab, id: newId(), bg: l.slot === "mid" || undefined, diag: { label: { arrow: a.id, slot: l.slot }, at: lab.p, text: lab.text } } as LabelObj);
    }
  }
  return out;
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });

function ends(a: DiagArrow): Partial<Style> {
  const tip = (t: DTip): { arrow: boolean; tip?: Tip } => (t === "arrow" ? { arrow: true } : t === "none" ? { arrow: false } : { arrow: false, tip: t as Tip });
  const s = tip(a.style.start);
  const e = tip(a.style.end);
  return { arrowStart: s.arrow, arrowEnd: e.arrow, ...(s.tip ? { startTip: s.tip } : {}), ...(e.tip ? { endTip: e.tip } : {}) };
}

/** What figure → diagram leaves out, by kind (for the confirm). */
export interface LeftOut {
  /** Shapes and lines that don't join two texts. */
  shapes: number;
  /** Texts that would share a cell with another. */
  texts: number;
}

export function leftOutText(l: LeftOut): string {
  const parts: string[] = [];
  if (l.shapes) parts.push(l.shapes === 1 ? "1 shape or line that doesn't join two texts" : `${l.shapes} shapes or lines that don't join two texts`);
  if (l.texts) parts.push(l.texts === 1 ? "1 text that would share a cell with another" : `${l.texts} texts that would share a cell with others`);
  return parts.join(" and ");
}

const unDollar = (t: string) => t.trim().replace(/^\$(.*)\$$/s, "$1");
/** Label text without the math style an arrow label gets in a figure. */
function labelText(t: string): { text: string; size?: -1 | 1 } {
  const s = unDollar(t);
  for (const size of [undefined, -1, 1] as (-1 | 1 | undefined)[]) {
    const pre = labelMathStyle(size);
    if (s.startsWith(pre) && !/[a-zA-Z]/.test(s[pre.length] ?? "")) return { text: s.slice(pre.length).trim(), ...(size ? { size } : {}) };
  }
  return { text: s };
}

const lineKind = (o: Obj, was?: DLine): DLine =>
  o.style.wave ? "squiggly" : o.style.dash !== "solid" ? o.style.dash : was === "double" ? "double" : "solid";
const tipOf = (arrow: boolean, t?: Tip): DTip => (arrow ? "arrow" : t === "bar" || t === "hook" || t === "twohead" ? t : "none");

/** The two ends of an open line or a one-piece curve. */
function lineEnds(o: Obj): { p0: Vec; p3: Vec; out?: Vec } | null {
  if (o.type === "path" && !o.closed && o.pts.length === 2) return { p0: o.pts[0], p3: o.pts[1] };
  if (o.type === "curve" && !o.closed && o.nodes.length === 2) return { p0: o.nodes[0].p, p3: o.nodes[1].p, out: o.nodes[0].hout };
  return null;
}

/** How far a point is from a text (from its box when known). */
function distTo(o: LabelObj, p: Vec): number {
  let b = null;
  try {
    b = labelBox(o);
  } catch {
    b = null;
  }
  const c = o.inkAt ?? o.p;
  if (!b) return Math.hypot(c.x - p.x, c.y - p.y);
  const dx = Math.max(b.minX - p.x, 0, p.x - b.maxX);
  const dy = Math.max(b.minY - p.y, 0, p.y - b.maxY);
  return Math.hypot(dx, dy);
}

/** A figure as a diagram, when it can be one. Objects made from a diagram
 *  come back as they were; other text becomes cells on the grid (nearest
 *  cell), lines and one-piece curves from one text to another become arrows
 *  (bent like the curve), and text beside such a line becomes its label. */
export function figureToDiagram(objs: Obj[], textWidthCm: number): { d: Diagram; dropped: number; left: LeftOut } {
  const tagGrid = objs.find((o) => o.diag?.grid)?.diag!.grid;
  const base = emptyDiagram(textWidthCm);
  const d0: Diagram = tagGrid ? { ...base, ...tagGrid } : base;
  const left: LeftOut = { shapes: 0, texts: 0 };
  const cells: DiagCell[] = [];
  const arrows: DiagArrow[] = [];
  const used = new Set<string>();
  const fresh = (id: string) => (used.has(id) ? newId() : (used.add(id), id));
  const labels = objs.filter((o): o is LabelObj => o.type === "label" && !!o.text.trim());
  const taken = (r: number, c: number) => cells.some((x) => x.r === r && x.c === c);
  const font = (o: LabelObj) => (o.font && o.font !== d0.font ? { font: o.font } : {});
  const colour = (o: Obj) => (o.style.stroke && o.style.stroke !== "black" ? { color: o.style.stroke } : {});

  // 1. Cells made from a diagram: where they were, unless moved.
  const cellOf = new Map<string, DiagCell>(); // label id → cell
  const byTagCell = new Map<string, DiagCell>(); // the diagram's cell id → cell
  const tagged = labels.filter((o) => o.diag?.cell);
  const L0 = tagged.length ? layoutOf({ ...d0, cells: tagged.map((o) => o.diag!.cell!), arrows: [] }) : null;
  for (const o of tagged) {
    const t = o.diag!.cell!;
    const at = o.diag!.at;
    let { r, c } = t;
    if (!at || Math.hypot(at.x - o.p.x, at.y - o.p.y) > 0.05) ({ r, c } = L0!.rcAt(o.inkAt ?? o.p));
    if (taken(r, c)) {
      left.texts++;
      continue;
    }
    const text = o.diag!.text === o.text ? t.text : unDollar(o.text);
    const { color: _c, font: _f, ...rest } = t;
    void _c;
    void _f;
    const cell: DiagCell = { ...rest, id: fresh(t.id), r, c, text, ...colour(o), ...font(o) };
    cells.push(cell);
    cellOf.set(o.id, cell);
    if (!byTagCell.has(t.id)) byTagCell.set(t.id, cell);
  }

  // 2. Arrows made from a diagram, with their labels.
  const labelsOf = new Map<string, LabelObj[]>();
  for (const o of labels) if (o.diag?.label) labelsOf.set(o.diag.label.arrow, [...(labelsOf.get(o.diag.label.arrow) ?? []), o]);
  const done = new Set<string>(); // objects used up
  for (const o of objs) {
    const t = o.diag?.arrow;
    if (!t || done.has(o.id) || !lineEnds(o)) continue;
    const A = byTagCell.get(t.from);
    const B = byTagCell.get(t.to);
    if (!A || !B || A === B) continue;
    const ls: Partial<Record<LabelSlot, DiagLabel>> = {};
    for (const lo of labelsOf.get(t.id) ?? []) {
      const slot = lo.diag!.label!.slot;
      const was = t.labels[slot];
      if (!was || ls[slot]) continue;
      const edited = lo.diag!.text !== lo.text;
      const lt = edited ? labelText(lo.text) : { text: was.text, size: was.size };
      const { size: _s, color: _c, ...restL } = was;
      void _s;
      void _c;
      ls[slot] = { ...restL, text: lt.text, ...(lt.size ? { size: lt.size } : {}), ...(lo.style.stroke && lo.style.stroke !== (o.style.stroke ?? "black") ? { color: lo.style.stroke } : {}) };
      done.add(lo.id);
    }
    arrows.push({
      ...t,
      id: fresh(t.id),
      from: A.id,
      to: B.id,
      style: { ...t.style, color: o.style.stroke ?? "black", width: round2(o.style.width), line: lineKind(o, t.style.line), start: tipOf(o.style.arrowStart, o.style.startTip), end: tipOf(o.style.arrowEnd, o.style.endTip) },
      labels: ls,
    });
    done.add(o.id);
  }

  // 3. The rest goes by shape. Lines between texts first: the texts at
  // their ends are cells, texts beside them their labels.
  const loose = labels.filter((o) => !cellOf.has(o.id) && !done.has(o.id));
  const nearest = (p: Vec, pool: LabelObj[]) => {
    let best: LabelObj | null = null;
    let bd = 0.45;
    for (const o of pool) {
      const dd = distTo(o, p);
      if (dd < bd) [bd, best] = [dd, o];
    }
    return best;
  };
  const allEnds = [...cellOf.keys()].map((id) => labels.find((o) => o.id === id)!).concat(loose);
  type Pending = { o: Obj; A: LabelObj; B: LabelObj; p0: Vec; p3: Vec; out?: Vec };
  const pending: Pending[] = [];
  const endLabels = new Set<string>();
  for (const o of objs) {
    if (o.type === "label" || done.has(o.id)) continue;
    const e = lineEnds(o);
    const A = e && nearest(e.p0, allEnds);
    const B = e && nearest(e.p3, allEnds);
    if (!e || !A || !B || A === B) continue;
    pending.push({ o, A, B, ...e });
    endLabels.add(A.id);
    endLabels.add(B.id);
  }
  // Texts beside a line (not at an end of one): its labels.
  const labelFor = new Map<string, { slot: LabelSlot; pos: number; o: LabelObj }[]>();
  for (const o of loose) {
    if (endLabels.has(o.id)) continue;
    const q = o.inkAt ?? o.p;
    let best: { k: Pending; dist: number; t: number; side: number } | null = null;
    for (const k of pending) {
      const v = sub(k.p3, k.p0);
      const len = Math.hypot(v.x, v.y) || 1;
      const t = ((q.x - k.p0.x) * v.x + (q.y - k.p0.y) * v.y) / (len * len);
      if (t < 0.1 || t > 0.9) continue;
      // Distance to the chord, less the bulge of a curve.
      const side = (v.x * (q.y - k.p0.y) - v.y * (q.x - k.p0.x)) / len;
      let bulge = 0;
      if (k.out) bulge = ((v.x * k.out.y - v.y * k.out.x) / len) * 0.75 * 4 * t * (1 - t);
      const dist = Math.abs(side - bulge);
      if (dist < 0.6 && (!best || dist < best.dist)) best = { k, dist, t, side: side - bulge };
    }
    if (!best) continue;
    const slot: LabelSlot = best.dist < 0.06 ? "mid" : best.side > 0 ? "left" : "right";
    const list = labelFor.get(best.k.o.id) ?? [];
    if (list.some((x) => x.slot === slot)) continue;
    list.push({ slot, pos: Math.round(best.t * 100), o });
    labelFor.set(best.k.o.id, list);
    done.add(o.id);
  }
  // The other texts are cells, on the grid.
  const L1 = layoutOf({ ...d0, cells, arrows: [] });
  for (const o of loose) {
    if (done.has(o.id)) continue;
    const { r, c } = cells.length ? L1.rcAt(o.inkAt ?? o.p) : { r: Math.round(-o.p.y / d0.rowSep), c: Math.round(o.p.x / d0.colSep) };
    if (taken(r, c)) {
      left.texts++;
      continue;
    }
    const cell: DiagCell = { id: newId(), r, c, text: unDollar(o.text), ...colour(o), ...font(o) };
    cells.push(cell);
    cellOf.set(o.id, cell);
  }
  for (const k of pending) {
    const A = cellOf.get(k.A.id);
    const B = cellOf.get(k.B.id);
    if (!A || !B || A === B) continue;
    // A curve's bend: the angle its start makes with the straight line.
    let curve = 0;
    if (k.out && Math.hypot(k.out.x, k.out.y) > 1e-6) {
      const v = sub(k.p3, k.p0);
      const ang = ((Math.atan2(k.out.y, k.out.x) - Math.atan2(v.y, v.x)) * 180) / Math.PI;
      curve = Math.round((((ang + 540) % 360) - 180) / BEND_STEP);
    }
    const ls: Partial<Record<LabelSlot, DiagLabel>> = {};
    const lf = labelFor.get(k.o.id) ?? [];
    for (const x of lf) {
      const lt = labelText(x.o.text);
      ls[x.slot] = { text: lt.text, ...(lt.size ? { size: lt.size } : {}), ...(x.o.style.stroke && x.o.style.stroke !== (k.o.style.stroke ?? "black") ? { color: x.o.style.stroke } : {}) };
    }
    const pos = lf.length ? Math.round(lf.reduce((t, x) => t + x.pos, 0) / lf.length) : 50;
    arrows.push({
      id: newId(),
      from: A.id,
      to: B.id,
      style: { ...DEFAULT_ARROW_STYLE, color: k.o.style.stroke ?? "black", width: round2(k.o.style.width), line: lineKind(k.o), start: tipOf(k.o.style.arrowStart, k.o.style.startTip), end: tipOf(k.o.style.arrowEnd, k.o.style.endTip) },
      labels: ls,
      pos,
      offset: 0,
      curve,
      shorten: [0, 100],
    });
    done.add(k.o.id);
  }
  for (const o of objs) if (o.type !== "label" && !done.has(o.id)) left.shapes++;
  return { d: { ...d0, cells, arrows }, dropped: left.shapes + left.texts, left };
}
