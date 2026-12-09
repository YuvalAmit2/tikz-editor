// Pointer handling in a diagram. A cell has an inner part around its text
// and an outer ring: drag from the inner part to another cell to make an
// arrow (empty ends get a \bullet); drag the outer ring of a cell to move it
// (with the other selected cells); drag the outer ring of an empty cell to
// select with a box. Click an arrow to select it; click a cell to write in
// it (an empty cell: a new one, unless the click just clears a selection);
// ⇧-click adds cells and arrows to the selection.
import type { Vec } from "../model/types";
import { store } from "../store";
import { addArrow, arrowAt, commitDiagram, defaultLabelSlot, diagram, editCellAt } from "./actions";
import { layoutOf } from "./labels";
import { cellAt, moveCells, type Diagram } from "./model";

export interface DEvent {
  screen: Vec;
  world: Vec;
  shift: boolean;
  meta: boolean;
}

type Drag =
  | { kind: "none" }
  | { kind: "arrow"; from: { r: number; c: number }; down: Vec; moved: boolean; shift: boolean; busy: boolean }
  | { kind: "move"; from: { r: number; c: number }; down: Vec; moved: boolean; shift: boolean }
  | { kind: "box"; start: Vec; add: string[] };

let drag: Drag = { kind: "none" };

const inside = (p: Vec, b: { minX: number; maxX: number; minY: number; maxY: number }) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

function hover(p: Vec) {
  const d = diagram()!;
  const L = layoutOf(d);
  const rc = L.rcAt(p);
  const cell = cellAt(d, rc.r, rc.c);
  return { ...rc, cell, inner: inside(p, L.inner(rc.r, rc.c, cell)) };
}

/** Pixels from an arrow (beyond its line) that still pick it. */
const PICK_PX = 12;

/** The arrow a click here would pick (not when on a cell's text). */
function pickArrow(p: Vec, h: ReturnType<typeof hover>) {
  const a = arrowAt(p, PICK_PX / store.get().view.zoom);
  return a && !(h.cell && h.inner && insideText(p, h)) ? a : null;
}

export function diagDown(e: DEvent) {
  const s = store.get();
  // Busy: something selected or being written; a click on empty space then
  // only clears that (it doesn't start a new cell).
  const busy = s.selection.length > 0 || !!s.editingLabel;
  const h = hover(e.world);
  // Finishes the edit (the text panel commits it when this changes), unless
  // the click is on the cell being written in (then only a drag ends it).
  const here = !!h.cell && s.editingLabel === "cell:" + h.cell.id;
  if (s.editingLabel && !here) store.set({ editingLabel: null });
  const a = pickArrow(e.world, h);
  if (a) {
    const sel = s.selection;
    // A click opens its label editor, as making an arrow does (⇧: only selects).
    if (e.shift) store.set({ selection: sel.includes(a.id) ? sel.filter((x) => x !== a.id) : [...sel, a.id], hoverObj: null });
    else store.set({ selection: [a.id], hoverObj: null, editingLabel: `lab:${a.id}:${defaultLabelSlot(a)}` });
    return;
  }
  if (h.inner) {
    drag = { kind: "arrow", from: { r: h.r, c: h.c }, down: e.screen, moved: false, shift: e.shift, busy };
    return;
  }
  if (h.cell) {
    const sel = s.selection;
    if (e.shift) store.set({ selection: sel.includes(h.cell.id) ? sel.filter((x) => x !== h.cell!.id) : [...sel, h.cell.id] });
    else if (!sel.includes(h.cell.id)) store.set({ selection: [h.cell.id] });
    drag = { kind: "move", from: { r: h.r, c: h.c }, down: e.screen, moved: false, shift: e.shift };
    return;
  }
  drag = { kind: "box", start: e.world, add: e.shift ? s.selection : [] };
  if (!e.shift) store.set({ selection: [] });
}

/** On the cell's text itself (arrows crossing a cell don't take its clicks there). */
function insideText(p: Vec, h: ReturnType<typeof hover>): boolean {
  const L = layoutOf(diagram()!);
  const s = h.cell ? L.textSize(h.cell) : null;
  if (!s) return false;
  const c = L.centre(h);
  return Math.abs(p.x - c.x) < s.w / 2 + 0.05 && Math.abs(p.y - c.y) < s.h / 2 + 0.05;
}

export function diagMove(e: DEvent) {
  const d = diagram();
  if (!d) return;
  const h = hover(e.world);
  const s = store.get();
  const dh = s.diagHover;
  if (!dh || dh.r !== h.r || dh.c !== h.c || dh.inner !== h.inner) store.set({ diagHover: { r: h.r, c: h.c, inner: h.inner } });
  // The arrow a click would pick lights up (not while dragging).
  const ha = drag.kind === "none" ? (pickArrow(e.world, h)?.id ?? null) : null;
  if (ha !== s.hoverObj) store.set({ hoverObj: ha });
  const far = (a: Vec) => Math.hypot(e.screen.x - a.x, e.screen.y - a.y) > 3;
  switch (drag.kind) {
    case "arrow": {
      if (!drag.moved && !far(drag.down)) return;
      if (!drag.moved && s.editingLabel) store.set({ editingLabel: null });
      drag.moved = true;
      const same = h.r === drag.from.r && h.c === drag.from.c;
      store.set({ diagDrag: { from: drag.from, to: e.world, target: same ? null : { r: h.r, c: h.c } } });
      return;
    }
    case "move": {
      if (!drag.moved && !far(drag.down)) return;
      if (!drag.moved && s.editingLabel) store.set({ editingLabel: null });
      drag.moved = true;
      const dr = h.r - drag.from.r;
      const dc = h.c - drag.from.c;
      const ok = !!moveCells(d, new Set(s.selection), dr, dc);
      const m = s.diagMove;
      if (!m || m.dr !== dr || m.dc !== dc || m.ok !== ok) store.set({ diagMove: { dr, dc, ok } });
      return;
    }
    case "box": {
      const a = drag.start;
      const b = { minX: Math.min(a.x, e.world.x), maxX: Math.max(a.x, e.world.x), minY: Math.min(a.y, e.world.y), maxY: Math.max(a.y, e.world.y) };
      // What the rectangle will select is highlighted while it grows.
      store.set({ marquee: b, selection: boxSelection(d, b, drag.add) });
      return;
    }
  }
}

/** The cells whose centres are in the box, and the arrows between them, plus `add`. */
function boxSelection(d: Diagram, b: { minX: number; maxX: number; minY: number; maxY: number }, add: string[]): string[] {
  const L = layoutOf(d);
  const cells = d.cells.filter((c) => inside(L.centre(c), b)).map((c) => c.id);
  const ids = new Set(cells);
  const arrows = d.arrows.filter((a) => ids.has(a.from) && ids.has(a.to)).map((a) => a.id);
  return [...new Set([...add, ...cells, ...arrows])];
}

export function diagUp(_e: DEvent) {
  const d = diagram();
  const g = drag;
  drag = { kind: "none" };
  if (!d) return;
  const s = store.get();
  switch (g.kind) {
    case "arrow": {
      const t = s.diagDrag?.target;
      store.set({ diagDrag: null });
      if (g.moved && t) return addArrow(g.from, t);
      if (g.moved) return;
      // A click: write in the cell there (⇧: add it to the selection).
      const cell = cellAt(d, g.from.r, g.from.c);
      if (g.shift) {
        if (cell) store.set({ selection: s.selection.includes(cell.id) ? s.selection.filter((x) => x !== cell.id) : [...s.selection, cell.id] });
        return;
      }
      if (cell || !g.busy) return editCellAt(g.from.r, g.from.c);
      store.set({ selection: [] });
      return;
    }
    case "move": {
      const m = s.diagMove;
      store.set({ diagMove: null });
      // A click on a cell (not a drag): write in it.
      if (!g.moved && !g.shift) return editCellAt(g.from.r, g.from.c);
      if (!g.moved || !m || !m.ok) return;
      const next = moveCells(d, new Set(s.selection), m.dr, m.dc);
      if (next) commitDiagram(next);
      return;
    }
    case "box": {
      const b = s.marquee;
      store.set({ marquee: null });
      if (!b) return;
      store.set({ selection: boxSelection(d, b, g.add) });
      return;
    }
  }
}

export function diagDoubleClick(e: DEvent) {
  const d = diagram();
  if (!d) return;
  const a = arrowAt(e.world, 6 / store.get().view.zoom);
  const h = hover(e.world);
  if (a && !h.cell) {
    store.set({ selection: [a.id], editingLabel: `lab:${a.id}:left` });
    return;
  }
  editCellAt(h.r, h.c);
}

export function diagLeave() {
  if (store.get().diagHover || store.get().hoverObj) store.set({ diagHover: null, hoverObj: null });
}
