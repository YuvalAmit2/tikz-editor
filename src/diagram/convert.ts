// Turning a diagram into a figure and back (the Diagram / Figure button):
// the same document, in the same tab and file.
import { DEFAULT_STYLE, newId, type CurveObj, type LabelObj, type Obj, type PathObj, type Style, type Tip, type Vec } from "../model/types";
import { bezSlice, type Layout } from "./layout";
import { DEFAULT_ARROW_STYLE, emptyDiagram, round2, type DiagArrow, type DiagCell, type Diagram, type DTip } from "./model";
import { arrowLabel, cellLabel } from "./labels";

/** A diagram drawn as a figure: cells become text, arrows become lines
 *  with the same ends, and arrow labels become text beside them. */
export function diagramToFigure(d: Diagram, L: Layout): Obj[] {
  const out: Obj[] = [];
  const cellIds = new Map<string, string>();
  for (const c of d.cells) {
    if (!c.text.trim()) continue;
    const id = newId();
    cellIds.set(c.id, id);
    out.push({ ...cellLabel(d, c, L.centre(c)), id });
  }
  for (const a of d.arrows) {
    const g = L.arrow(a);
    if (!g) continue;
    const [p0, c1, c2, p3] = bezSlice(g.bez, g.t0, g.t1);
    const style: Style = { ...DEFAULT_STYLE, stroke: a.style.color, width: a.style.width, dash: a.style.line === "dashed" ? "dashed" : a.style.line === "dotted" ? "dotted" : "solid", ...(a.style.line === "squiggly" ? { wave: "snake" as const } : {}), ...ends(a) };
    const straight = a.curve === 0;
    const line: PathObj | CurveObj = straight
      ? { id: newId(), type: "path", style, pts: [p0, p3], closed: false }
      : { id: newId(), type: "curve", style, closed: false, nodes: [{ p: p0, mode: "manual", hin: { x: 0, y: 0 }, hout: sub(c1, p0) }, { p: p3, mode: "manual", hin: sub(c2, p3), hout: { x: 0, y: 0 } }] };
    out.push(line);
    for (const l of g.labels) {
      const lab = arrowLabel(d, a, l.slot, l.c);
      out.push({ ...lab, id: newId(), bg: lab.bg || undefined } as LabelObj);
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

/** A figure as a diagram, when it can be one: text becomes cells on the
 *  square grid (nearest cell), and straight lines from one text to another
 *  become arrows. `dropped` counts what has no place in a diagram (other
 *  shapes, two texts in one cell). */
export function figureToDiagram(objs: Obj[], textWidthCm: number): { d: Diagram; dropped: number } {
  const d = emptyDiagram(textWidthCm);
  const cells: DiagCell[] = [];
  const byLabel = new Map<string, DiagCell>();
  let dropped = 0;
  const labels = objs.filter((o): o is LabelObj => o.type === "label" && !!o.text.trim());
  for (const o of labels) {
    const r = Math.round(-o.p.y / d.rowSep);
    const c = Math.round(o.p.x / d.colSep);
    if (cells.some((x) => x.r === r && x.c === c)) {
      dropped++;
      continue;
    }
    const text = o.text.trim().replace(/^\$(.*)\$$/s, "$1");
    const cell: DiagCell = { id: newId(), r, c, text, ...(o.style.stroke && o.style.stroke !== "black" ? { color: o.style.stroke } : {}), ...(o.font ? { font: o.font } : {}) };
    cells.push(cell);
    byLabel.set(o.id, cell);
  }
  const arrows: DiagArrow[] = [];
  const near = (p: Vec) => {
    let best: LabelObj | null = null;
    let bd = 0.8;
    for (const o of labels) {
      const dd = Math.hypot(o.p.x - p.x, o.p.y - p.y);
      if (dd < bd && byLabel.has(o.id)) [bd, best] = [dd, o];
    }
    return best;
  };
  for (const o of objs) {
    if (o.type === "label") continue;
    const ends = o.type === "path" && !o.closed && o.pts.length === 2 ? [o.pts[0], o.pts[1]] : null;
    const A = ends && near(ends[0]);
    const B = ends && near(ends[1]);
    if (!A || !B || A === B) {
      dropped++;
      continue;
    }
    const tip = (arrow: boolean, t?: Tip): DTip => (arrow ? "arrow" : t === "bar" || t === "hook" || t === "twohead" ? t : "none");
    arrows.push({
      id: newId(),
      from: byLabel.get(A.id)!.id,
      to: byLabel.get(B.id)!.id,
      style: { ...DEFAULT_ARROW_STYLE, color: o.style.stroke ?? "black", width: round2(o.style.width), line: o.style.wave ? "squiggly" : o.style.dash, start: tip(o.style.arrowStart, o.style.startTip), end: tip(o.style.arrowEnd, o.style.endTip) },
      labels: {},
      pos: 50,
      offset: 0,
      curve: 0,
      shorten: [0, 100],
    });
  }
  return { d: { ...d, cells, arrows }, dropped };
}
