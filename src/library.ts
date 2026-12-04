// Figure library: save a selection under a name, insert it into any figure.
// Each item is a JSON file in the library folder (Settings), with the objects
// (centred on the origin) and an SVG thumbnail.
import { call } from "./api/client";
import { getLabel, labelBox, labelImage, labelNodeBox } from "./labels/render";
import { curvePathD } from "./model/curve";
import { geomBox, ptToCm, transformObj, translation, unionBox, type Box } from "./model/geometry";
import { snapGrid } from "./model/snap";
import type { Obj } from "./model/types";
import { xcolorCss } from "./model/xcolor";
import { freshCopies } from "./model/copies";
import { waved } from "./model/wave";
import { askText, store } from "./store";
import type { DiagArrow, DiagCell, Diagram } from "./diagram/model";
import { setLattice } from "./diagram/model";
import { cellLabel, layoutOf } from "./diagram/labels";
import { pasteDiag, selectedCells, setClip } from "./diagram/actions";

export interface LibraryItem {
  name: string;
  created: number;
  objects: Obj[];
  /** SVG markup */
  thumb: string;
  /** File name in the library folder (set when listed). */
  file?: string;
  /** A piece of a diagram (cells moved so the top-left one is at 0, 0). */
  diagram?: { cells: DiagCell[]; arrows: DiagArrow[] };
}

let items: LibraryItem[] = [];
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
export const libraryStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  version: () => version,
  items: () => items,
  /** The items that go in what's open: diagram pieces in a diagram, figures otherwise. */
  shown: () => items.filter((i) => !!i.diagram === !!store.get().scene.diagram),
};

export async function reloadLibrary() {
  try {
    items = await call<LibraryItem[]>("listLibrary");
  } catch (e) {
    store.flash(`Couldn't read the library: ${(e as Error).message}`);
  }
  changed();
}

const boxOfObjs = (objs: Obj[]): Box | null => {
  let b: Box | null = null;
  for (const o of objs) b = unionBox(b, o.type === "label" ? labelBox(o) : geomBox(o));
  return b;
};

export async function saveSelectionToLibrary() {
  if (store.get().scene.diagram) return saveDiagramToLibrary();
  const sel = store.selected();
  if (sel.length === 0) return store.flash("Select what to save first");
  const name = await askText("Save to library", { ok: "Save" });
  if (!name) return;
  if (items.some((i) => i.name.toLowerCase() === name.toLowerCase()) && !window.confirm(`Replace “${name}” in the library?`)) return;
  const b = boxOfObjs(sel)!;
  const m = translation(-(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2);
  const objects = sel.map((o) => transformObj(o, m));
  const item: LibraryItem = { name, created: Date.now(), objects, thumb: thumbnailSvg(sel) };
  try {
    await call("saveLibraryItem", { item });
    store.flash(`Saved “${name}” to the library`);
  } catch (e) {
    store.flash(`Couldn't save: ${(e as Error).message}`);
  }
  await reloadLibrary();
}

export async function renameLibraryItem(item: LibraryItem) {
  if (!item.file) return;
  const name = await askText("Rename", { initial: item.name, ok: "Rename" });
  if (!name || name.trim() === item.name) return;
  try {
    await call("renameLibraryItem", { file: item.file, name });
  } catch (e) {
    store.flash(`Couldn't rename: ${(e as Error).message}`);
  }
  await reloadLibrary();
}

/** Move an item to position `to` (drag and drop in the panel). */
export async function moveLibraryItem(item: LibraryItem, to: number) {
  const list = items.filter((i) => i !== item);
  list.splice(Math.max(0, Math.min(to, list.length)), 0, item);
  items = list;
  changed();
  await call("setLibraryOrder", { files: list.map((i) => i.file).filter(Boolean) });
}

export async function deleteLibraryItem(item: LibraryItem) {
  if (!item.file || !window.confirm(`Delete “${item.name}” from the library?`)) return;
  await call("deleteLibraryItem", { file: item.file });
  await reloadLibrary();
}

/** Place a copy at the middle of the view (snapped to the grid), selected.
 *  `scale`: smaller or larger than it was saved (½, 2). */
export function insertLibraryItem(item: LibraryItem, where?: { x: number; y: number } | null, scale = 1) {
  const s = store.get();
  if (!!item.diagram !== !!s.scene.diagram) return store.flash(item.diagram ? "That's a diagram: insert it into a diagram" : "That's a figure: insert it into a figure");
  if (item.diagram) {
    const d = s.scene.diagram!;
    const L = layoutOf(d);
    const rc = L.rcAt(where ?? { x: s.view.cx, y: s.view.cy });
    // The library keeps square-lattice cells; on the hexagonal one, place them as setLattice would.
    const piece = d.lattice === "hex" ? setLattice({ ...d, lattice: "square", cells: item.diagram.cells, arrows: [] }, "hex").cells : item.diagram.cells;
    setClip({ cells: piece, arrows: item.diagram.arrows });
    return pasteDiag(rc);
  }
  const c = where ?? { x: s.view.cx, y: s.view.cy };
  const at = s.settings.snapToGrid ? snapGrid(c, s.settings.gridSize) : c;
  // Saved centred on the origin: scaled about it, then moved there.
  const m = { a: scale, b: 0, c: 0, d: scale, e: at.x, f: at.y };
  const copies = freshCopies(item.objects, m);
  store.commit({ ...s.scene, objects: [...s.scene.objects, ...copies] }, { selection: copies.map((o) => o.id), tool: "select", pointEdit: null, editingLabel: null });
}

async function saveDiagramToLibrary() {
  const d = store.get().scene.diagram!;
  let cells = selectedCells(d);
  if (!cells.length) cells = d.cells;
  if (!cells.length) return store.flash("Select cells to save first");
  const name = await askText("Save to library", { ok: "Save" });
  if (!name) return;
  if (items.some((i) => i.name.toLowerCase() === name.toLowerCase()) && !window.confirm(`Replace “${name}” in the library?`)) return;
  const ids = new Set(cells.map((c) => c.id));
  const arrows = d.arrows.filter((a) => ids.has(a.from) && ids.has(a.to));
  // Kept on the square lattice, top-left cell at (0, 0).
  const sq = d.lattice === "hex" ? setLattice({ ...d, cells }, "square").cells : cells;
  const r0 = Math.min(...sq.map((c) => c.r));
  const c0 = Math.min(...sq.map((c) => c.c));
  const piece = { cells: sq.map((c) => ({ ...c, r: c.r - r0, c: c.c - c0 })), arrows };
  const item: LibraryItem = { name, created: Date.now(), objects: [], thumb: diagramThumb(d, cells, arrows), diagram: piece };
  try {
    await call("saveLibraryItem", { item });
    store.flash(`Saved “${name}” to the library`);
  } catch (e) {
    store.flash(`Couldn't save: ${(e as Error).message}`);
  }
  await reloadLibrary();
}

/** A thumbnail of some of a diagram: its cells' text and its arrows as lines. */
function diagramThumb(d: Diagram, cells: DiagCell[], arrows: DiagArrow[]): string {
  const L = layoutOf(d);
  const parts: string[] = [];
  let b: Box | null = null;
  for (const c of cells) {
    const p = L.centre(c);
    const o = cellLabel(d, c, p);
    const e = getLabel(o);
    const lb = labelNodeBox(o);
    b = unionBox(b, lb ?? { minX: p.x - 0.2, maxX: p.x + 0.2, minY: p.y - 0.2, maxY: p.y + 0.2 });
    const url = e && e.status === "ok" ? labelImage(e, 120) : null;
    if (url && lb) parts.push(`<g transform="translate(${lb.minX},${lb.maxY}) scale(1,-1)"><image href="${esc(url)}" width="${lb.maxX - lb.minX}" height="${lb.maxY - lb.minY}" preserveAspectRatio="none"/></g>`);
  }
  for (const a of arrows) {
    const g = L.arrow(a);
    if (!g) continue;
    const q = g.bez;
    parts.push(`<path d="M${q[0].x},${q[0].y} C${q[1].x},${q[1].y} ${q[2].x},${q[2].y} ${q[3].x},${q[3].y}" stroke="${xcolorCss(a.style.color)}" stroke-width="1.2" vector-effect="non-scaling-stroke" fill="none"/>`);
  }
  const bb = b ?? { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  const pad = Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY, 0.5) * 0.08;
  const w = bb.maxX - bb.minX + 2 * pad;
  const h = bb.maxY - bb.minY + 2 * pad;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bb.minX - pad} ${-(bb.minY - pad + h)} ${w} ${h}" preserveAspectRatio="xMidYMid meet"><g transform="scale(1,-1)">${parts.join("")}</g></svg>`;
}

// ---------------------------------------------------------------- thumbnails

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** A small standalone SVG of the objects (y up, fitted to a 4:3 box). */
export function thumbnailSvg(objs: Obj[]): string {
  const b = boxOfObjs(objs) ?? { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY, 0.5) * 0.08;
  const x0 = b.minX - pad;
  const y0 = b.minY - pad;
  const w = b.maxX - b.minX + 2 * pad;
  const h = b.maxY - b.minY + 2 * pad;
  const parts: string[] = [];
  const stroke = (o: Obj) => {
    const st = o.style;
    const sw = Math.max(1, st.width * 2.2);
    return `stroke="${st.stroke ? xcolorCss(st.stroke) : "none"}" stroke-width="${sw}" vector-effect="non-scaling-stroke" fill="${st.fill ? xcolorCss(st.fill) : "none"}"${st.fill && st.opacity !== undefined && st.opacity < 1 ? ` fill-opacity="${st.opacity}"` : ""}${st.dash === "dashed" ? ' stroke-dasharray="4 3"' : st.dash === "dotted" ? ' stroke-dasharray="1 2.5"' : ""}`;
  };
  for (const orig of objs) {
    // Waves and braces as the line they draw.
    const o: Obj = (!orig.parts?.length && waved(orig)) || orig;
    switch (o.type) {
      case "path":
        parts.push(`<path d="${o.pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ")}${o.closed ? " Z" : ""}" ${stroke(o)}/>`);
        break;
      case "curve":
        parts.push(`<path d="${curvePathD(o)}" ${stroke(o)}/>`);
        break;
      case "ellipse":
        parts.push(`<ellipse cx="0" cy="0" rx="${o.rx}" ry="${o.ry}" transform="translate(${o.c.x},${o.c.y}) rotate(${o.rot})" ${stroke(o)}/>`);
        break;
      case "point":
        parts.push(`<circle cx="${o.p.x}" cy="${o.p.y}" r="${Math.max(ptToCm(o.size), w / 60)}" fill="${xcolorCss(o.style.stroke ?? "black")}"/>`);
        break;
      case "label": {
        const e = getLabel(o);
        const lb = labelNodeBox(o);
        const url = e && e.status === "ok" ? labelImage(e, 120) : null;
        if (url && lb) parts.push(`<g transform="translate(${lb.minX},${lb.maxY}) scale(1,-1)"><image href="${esc(url)}" width="${lb.maxX - lb.minX}" height="${lb.maxY - lb.minY}" preserveAspectRatio="none"/></g>`);
        break;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${-(y0 + h)} ${w} ${h}" preserveAspectRatio="xMidYMid meet"><g transform="scale(1,-1)">${parts.join("")}</g></svg>`;
}
