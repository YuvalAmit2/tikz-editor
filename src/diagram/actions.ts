// Commands for diagrams.
import { store, TRUE_ZOOM } from "../store";
import { newId } from "../model/types";
import { layoutOf } from "./labels";
import { bezPoint } from "./layout";
import { DEFAULT_ARROW_STYLE, cellAt, emptyDiagram, moveCells, newArrow, removeIds, setLattice, type ArrowStyle, type DiagArrow, type DiagCell, type Diagram, type LabelSlot } from "./model";

export const diagram = () => store.get().scene.diagram ?? null;

export function commitDiagram(d: Diagram, extra: Parameters<typeof store.commit>[1] = {}) {
  store.commit({ ...store.get().scene, diagram: d }, extra);
}

/** Style for new arrows (the last one picked in the panel). */
let newStyle: ArrowStyle = { ...DEFAULT_ARROW_STYLE };
export const newArrowStyle = () => newStyle;

export function selectedCells(d = diagram()): DiagCell[] {
  const sel = new Set(store.get().selection);
  return d ? d.cells.filter((c) => sel.has(c.id)) : [];
}
export function selectedArrows(d = diagram()): DiagArrow[] {
  const sel = new Set(store.get().selection);
  return d ? d.arrows.filter((a) => sel.has(a.id)) : [];
}

/** Turn this tab into an empty diagram. */
export function startDiagram() {
  const s = store.get();
  const d = emptyDiagram(s.settings.textWidthCm, s.settings.textHeightCm);
  store.resetHistory();
  store.set({ scene: { version: 1, objects: [], diagram: d }, selection: [], editingLabel: null, dirty: false, view: { cx: d.colSep * 1.5, cy: -d.rowSep, zoom: TRUE_ZOOM * 1.5 } });
}

export function deleteDiagSelection() {
  const d = diagram();
  if (!d) return;
  const ids = new Set(store.get().selection);
  if (!ids.size) return;
  commitDiagram(removeIds(d, ids), { selection: [] });
}

/** Make a cell at (r, c) if there's none (with this text); returns its id and the diagram. */
export function ensureCell(d: Diagram, r: number, c: number, text: string): { d: Diagram; id: string } {
  const have = cellAt(d, r, c);
  if (have) return { d, id: have.id };
  const cell: DiagCell = { id: newId(), r, c, text };
  return { d: { ...d, cells: [...d.cells, cell] }, id: cell.id };
}

/** An arrow from one cell to another; empty ends get a \bullet (as in quiver). */
export function addArrow(from: { r: number; c: number }, to: { r: number; c: number }) {
  let d = diagram();
  if (!d) return;
  const a = ensureCell(d, from.r, from.c, "\\bullet");
  const b = ensureCell(a.d, to.r, to.c, "\\bullet");
  d = b.d;
  const arrow = newArrow(a.id, b.id, { ...newStyle, start: "none", end: "arrow", hookFlip: undefined });
  commitDiagram({ ...d, arrows: [...d.arrows, arrow] }, { selection: [arrow.id] });
  // Straight on to its label (an empty label goes again when the editor closes).
  store.set({ editingLabel: `lab:${arrow.id}:left` });
}

/** Edit a cell's text in the text panel (making the cell if needed). */
export function editCellAt(r: number, c: number) {
  const d = diagram();
  if (!d) return;
  const have = cellAt(d, r, c);
  if (have) {
    // Already writing in it: the click puts the cursor at the end of the text.
    if (store.get().editingLabel === "cell:" + have.id) return focusEditorEnd();
    return store.set({ selection: [have.id], editingLabel: "cell:" + have.id });
  }
  const { d: d2, id } = ensureCell(d, r, c, "");
  store.preview({ ...store.get().scene, diagram: d2 });
  store.set({ selection: [id], editingLabel: "cell:" + id });
}

/** Which label an arrow's editor opens on: the one written in last; else the
 *  left one, or the middle one when only that exists. */
export const defaultLabelSlot = (a: DiagArrow): LabelSlot =>
  a.lastLabel && a.labels[a.lastLabel] ? a.lastLabel : a.labels.left || !a.labels.mid ? "left" : "mid";

/** Set by the text panel: focus its editor with the cursor at the end. */
let focusEnd: (() => void) | null = null;
export const setFocusEditorEnd = (f: (() => void) | null) => (focusEnd = f);
const focusEditorEnd = () => focusEnd?.();

export function editArrowLabel(id: string, slot: LabelSlot) {
  store.set({ selection: [id], editingLabel: `lab:${id}:${slot}` });
}

export function moveSelectedCells(dr: number, dc: number) {
  const d = diagram();
  if (!d) return;
  const ids = new Set(selectedCells(d).map((c) => c.id));
  if (!ids.size) return;
  const m = moveCells(d, ids, dr, dc);
  if (m) commitDiagram(m);
}

export function changeArrows(f: (a: DiagArrow) => DiagArrow, styleOnly?: Partial<ArrowStyle>) {
  const d = diagram();
  if (!d) return;
  const sel = new Set(selectedArrows(d).map((a) => a.id));
  // New arrows take the look last picked.
  // (not the ends: every new arrow starts with a blank base and one head)
  if (styleOnly) {
    const { start: _s, end: _e, hookFlip: _h, ...rest } = styleOnly;
    newStyle = { ...newStyle, ...rest };
  }
  if (!sel.size) {
    store.set({ style: { ...store.get().style } }); // redraw the panel
    return;
  }
  commitDiagram({ ...d, arrows: d.arrows.map((a) => (sel.has(a.id) ? f(a) : a)) });
}

export const setArrowStyle = (patch: Partial<ArrowStyle>) => changeArrows((a) => ({ ...a, style: { ...a.style, ...patch } }), patch);

export function changeCells(f: (c: DiagCell) => DiagCell) {
  const d = diagram();
  if (!d) return;
  const sel = new Set(selectedCells(d).map((c) => c.id));
  if (!sel.size) return;
  commitDiagram({ ...d, cells: d.cells.map((c) => (sel.has(c.id) ? f(c) : c)) });
}

export function setDiagram(patch: Partial<Diagram>) {
  const d = diagram();
  if (!d) return;
  let next = { ...d, ...patch };
  if (patch.lattice) next = setLattice({ ...d, ...patch, lattice: d.lattice }, patch.lattice);
  commitDiagram(next);
}

/** Box of the diagram's content, or null when empty. */
export function diagramBox() {
  const d = diagram();
  return d ? layoutOf(d).box() : null;
}

/** The arrow under a point (within `tol` cm of its line's edge, or on one of
 *  its labels), or null. */
export function arrowAt(p: { x: number; y: number }, tol: number): DiagArrow | null {
  const d = diagram();
  if (!d) return null;
  const L = layoutOf(d);
  let best: DiagArrow | null = null;
  let bd = Infinity;
  for (const a of d.arrows) {
    const g = L.arrow(a);
    if (!g) continue;
    for (const l of g.labels) {
      if (Math.abs(p.x - l.c.x) < l.size.w / 2 + 0.03 && Math.abs(p.y - l.c.y) < l.size.h / 2 + 0.03) return a;
    }
    // Distance to the drawn part (a fine polyline), from the line's edge.
    const half = (a.style.width / 72.27) * 2.54 * (a.style.line === "double" ? 1.6 : 0.5);
    const n = 80;
    let prev = bezPoint(g.bez, g.t0);
    for (let i = 1; i <= n; i++) {
      const q = bezPoint(g.bez, g.t0 + ((g.t1 - g.t0) * i) / n);
      const dd = segDist(p, prev, q) - half;
      if (dd < tol && dd < bd) {
        bd = dd;
        best = a;
      }
      prev = q;
    }
  }
  return best;
}

function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// ---------------------------------------------------------------- keys, copy and paste

let clip: { cells: DiagCell[]; arrows: DiagArrow[] } | null = null;
export const setClip = (c: typeof clip) => (clip = c);

export function copyDiag() {
  const d = diagram();
  if (!d) return;
  const cells = selectedCells(d);
  if (!cells.length) return store.flash("Select cells to copy");
  const ids = new Set(cells.map((c) => c.id));
  clip = { cells, arrows: d.arrows.filter((a) => ids.has(a.from) && ids.has(a.to)) };
  store.flash(`Copied ${cells.length} cell${cells.length > 1 ? "s" : ""}`);
}

/** Paste the copied cells: one row below where they were, or further down until there's room. */
export function pasteDiag(at?: { r: number; c: number }) {
  const d = diagram();
  if (!d || !clip) return;
  const r0 = Math.min(...clip.cells.map((c) => c.r));
  const c0 = Math.min(...clip.cells.map((c) => c.c));
  let dr = at ? at.r - r0 : 1;
  let dc = at ? at.c - c0 : 0;
  if (d.lattice === "hex" && (((dr + dc) % 2) + 2) % 2) dc++;
  const free = () => clip!.cells.every((c) => !cellAt(d, c.r + dr, c.c + dc));
  for (let k = 0; k < 50 && !free(); k++) dr += d.lattice === "hex" ? 2 : 1;
  const idMap = new Map<string, string>();
  const cells = clip.cells.map((c) => {
    const id = newId();
    idMap.set(c.id, id);
    return { ...c, id, r: c.r + dr, c: c.c + dc };
  });
  const arrows = clip.arrows.map((a) => ({ ...a, id: newId(), from: idMap.get(a.from)!, to: idMap.get(a.to)! }));
  commitDiagram({ ...d, cells: [...d.cells, ...cells], arrows: [...d.arrows, ...arrows] }, { selection: [...cells, ...arrows].map((x) => x.id) });
}

export function selectAllDiag() {
  const d = diagram();
  if (d) store.set({ selection: [...d.cells.map((c) => c.id), ...d.arrows.map((a) => a.id)] });
}

/** Keys in a diagram (without ⌘). True: handled. */
export function diagKey(e: KeyboardEvent): boolean {
  const d = diagram();
  if (!d) return false;
  const s = store.get();
  if (e.key === "Escape") {
    store.set({ selection: [], editingLabel: null });
    return true;
  }
  if (e.key === "Enter") {
    const cells = selectedCells(d);
    const arrows = selectedArrows(d);
    e.preventDefault();
    if (cells.length === 1) store.set({ editingLabel: "cell:" + cells[0].id });
    else if (arrows.length === 1) editArrowLabel(arrows[0].id, defaultLabelSlot(arrows[0]));
    else if (s.diagHover) editCellAt(s.diagHover.r, s.diagHover.c);
    return true;
  }
  if (e.key === "Backspace" || e.key === "Delete") {
    deleteDiagSelection();
    return true;
  }
  if (e.key.startsWith("Arrow")) {
    e.preventDefault();
    const step = d.lattice === "hex" ? 2 : 1;
    const m: Record<string, [number, number]> = { ArrowLeft: [0, -step], ArrowRight: [0, step], ArrowUp: [d.lattice === "hex" ? -1 : -1, d.lattice === "hex" ? -1 : 0], ArrowDown: [1, d.lattice === "hex" ? 1 : 0] };
    const [dr, dc] = m[e.key];
    moveSelectedCells(dr, dc);
    return true;
  }
  if (/^[1-7]$/.test(e.key)) {
    setArrowStyle({ width: [0.1, 0.2, 0.4, 0.6, 0.8, 1.2, 1.6][parseInt(e.key) - 1] });
    return true;
  }
  if (e.key === "-" || e.key === ".") {
    const want = e.key === "-" ? "dashed" : "dotted";
    const a = selectedArrows(d)[0];
    setArrowStyle({ line: (a ? a.style.line : newStyle.line) === want ? "solid" : want });
    return true;
  }
  if (e.key === "_") {
    setArrowStyle({ line: "solid" });
    return true;
  }
  // Other drawing keys do nothing here (Space still pans, ⇧1 still fits).
  return !(e.key === " " || (e.shiftKey && e.key === "!"));
}
