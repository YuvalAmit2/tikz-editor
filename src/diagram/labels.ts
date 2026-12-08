// A diagram's text (cells, arrow labels) goes through the same LaTeX label
// compiler as figure labels: each is a label object that isn't in the scene.
import { hasMathDelimiters } from "../labels/mode";
import { labelInkSize, labelStore, nodePointForInk, setExtraLabels } from "../labels/render";
import { DEFAULT_STYLE, type LabelObj, type Vec } from "../model/types";
import { store } from "../store";
import { Layout, type Measure } from "./layout";
import { labelMathStyle, type DiagArrow, type DiagCell, type Diagram, type LabelSlot } from "./model";

/** The label placed so its ink (what you see) is centred on p: cells and
 *  arrows are laid out with the ink boxes, so a \bullet sits in the middle of
 *  its cell and on the arrows' line, however its TeX box lies around it. */
function inkCentred(o: LabelObj, p: Vec): LabelObj {
  return { ...o, p: nodePointForInk(o, p, "center"), inkAt: p };
}

export function cellLabel(d: Diagram, c: DiagCell, p: Vec = { x: 0, y: 0 }): LabelObj {
  return inkCentred({ id: "cell:" + c.id, type: "label", p, text: c.text, textMode: false, anchor: "center", font: c.font ?? d.font, style: { ...DEFAULT_STYLE, stroke: c.color ?? "black" } }, p);
}

/** Arrow labels are \scriptstyle, as in tikz-cd. */
export function arrowLabel(d: Diagram, a: DiagArrow, slot: LabelSlot, p: Vec = { x: 0, y: 0 }): LabelObj {
  const l = a.labels[slot];
  const t = l?.text ?? "";
  const text = t.trim() && !hasMathDelimiters(t) ? labelMathStyle(l?.size) + " " + t : t;
  // A middle label's gap in the line is cut by the arrow (View), square to it.
  return inkCentred({ id: `lab:${a.id}:${slot}`, type: "label", p, text, textMode: false, anchor: "center", font: d.font, style: { ...DEFAULT_STYLE, stroke: l?.color ?? a.style.color } }, p);
}

export function allLabels(d: Diagram): LabelObj[] {
  const out = d.cells.filter((c) => c.text.trim()).map((c) => cellLabel(d, c));
  for (const a of d.arrows) for (const s of ["left", "mid", "right"] as LabelSlot[]) if (a.labels[s]?.text.trim()) out.push(arrowLabel(d, a, s));
  return out;
}

export function measureFor(d: Diagram): Measure {
  return {
    cell: (c) => labelInkSize(cellLabel(d, c)),
    label: (a, s) => labelInkSize(arrowLabel(d, a, s)),
  };
}

let memo: { d: Diagram; v: number; L: Layout } | null = null;
/** The layout of a diagram with the text sizes known so far. */
export function layoutOf(d: Diagram): Layout {
  const v = labelStore.version();
  if (memo && memo.d === d && memo.v === v) return memo.L;
  const L = new Layout(d, measureFor(d));
  memo = { d, v, L };
  return L;
}

setExtraLabels(() => {
  const d = store.get().scene.diagram;
  return d ? allLabels(d) : [];
});

// For the UI tests: where a cell's centre is (cm).
if (typeof window !== "undefined") (window as any).__diagCentre = (r: number, c: number) => {
  const d = store.get().scene.diagram;
  return d ? layoutOf(d).centre({ r, c }) : null;
};
// …and the top corner of a cell's hexagon (hexagonal lattice).
if (typeof window !== "undefined") (window as any).__diagHex = (r: number, c: number) => {
  const d = store.get().scene.diagram;
  return d ? layoutOf(d).hexCorners(r, c)[0] : null;
};
