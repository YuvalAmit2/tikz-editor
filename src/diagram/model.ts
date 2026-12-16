// Commutative diagrams (.diag files): a grid of cells with math in them and
// arrows between cells, written out as tikz-cd. Much of how this works (cells
// that size themselves, dragging between cells to make an arrow, the arrow
// options: position, offset, curve, length) follows quiver
// (https://q.uiver.app, MIT licence, by Nathanael Arkor); the code is our own.
import { FONT_SIZES, newId, type FontSize } from "../model/types";

/** What goes at an end of an arrow. */
export type DTip = "none" | "arrow" | "twohead" | "hook" | "bar";
export type DLine = "solid" | "dashed" | "dotted" | "squiggly" | "double";
export type LabelSlot = "left" | "mid" | "right";
export const LABEL_SLOTS: LabelSlot[] = ["left", "mid", "right"];

export interface DiagCell {
  id: string;
  /** Row (down) and column (right). On the hexagonal lattice, columns are
   *  half steps and r + c is even. */
  r: number;
  c: number;
  /** Math, as typed (tikz-cd cells are in math mode). */
  text: string;
  /** xcolor expression; black when unset. */
  color?: string;
  /** Text size of this cell when not the diagram's. */
  font?: FontSize;
}

export interface DiagLabel {
  text: string;
  /** Written along the arrow (TikZ "sloped") instead of upright. */
  along?: boolean;
  /** Where along the arrow, 0–100; unset: the arrow's `pos`. */
  pos?: number;
  /** xcolor expression; unset: the arrow's colour. */
  color?: string;
  /** Size: -1 \scriptscriptstyle, unset \scriptstyle (tikz-cd's), 1 \textstyle. */
  size?: -1 | 1;
}

/** The math style of a label of this size. */
export const labelMathStyle = (size?: -1 | 1) => (size === 1 ? "\\textstyle" : size === -1 ? "\\scriptscriptstyle" : "\\scriptstyle");

export interface ArrowStyle {
  /** xcolor expression for the arrow and its labels. */
  color: string;
  /** Line width in pt (0.4: tikz-cd's own; new arrows 0.6, thickness 4). */
  width: number;
  line: DLine;
  start: DTip;
  end: DTip;
  /** Hooks curl the other way (clicking the hook button again). */
  hookFlip?: boolean;
}

export interface DiagArrow {
  id: string;
  from: string;
  to: string;
  style: ArrowStyle;
  labels: Partial<Record<LabelSlot, DiagLabel>>;
  /** Where along the arrow its labels sit, 0–100 (quiver's "position"). */
  pos: number;
  /** Sideways shift in steps of tikz-cd's shift left (negative: right). */
  offset: number;
  /** Bend in steps of 15° (negative: the other way). */
  curve: number;
  /** The part of the arrow that's drawn, in % of its length from the start
   *  (quiver's "length"): [0, 100] is all of it. */
  shorten: [number, number];
  /** The label written in most recently: where a click on the arrow opens the editor. */
  lastLabel?: LabelSlot;
}

/** The editor's arrowhead (and the exported tip): an open chevron with barbs
 *  `len` long and `half` out to each side, each in pt plus a number of line widths. */
export const TIP = { len: [1.5, 2.5], half: [1.1, 1.75] } as const;

export interface Diagram {
  lattice: "square" | "hex";
  /** Size of an empty cell, in cm: across (column sep) and down (row sep). */
  colSep: number;
  rowSep: number;
  /** Text size of the cells (labels are \scriptstyle of it, as in tikz-cd). */
  font: FontSize;
  /** Show the ⅓, ½ and whole text height. */
  /** Old files only: the marks now follow Settings (showHeightGuide). */
  heightMarks?: boolean;
  cells: DiagCell[];
  arrows: DiagArrow[];
}

export const DEFAULT_ARROW_STYLE: ArrowStyle = { color: "black", width: 0.6, line: "solid", start: "none", end: "arrow" };

/** The sizes the Row sep and Col sep sliders offer, as how many empty cells
 *  fit down the text height and across the text width. Whole numbers, so
 *  empty cells line up with the page marks (an even count down: the half
 *  text height mark too). The middle one is the normal size. */
export const COLS_ACROSS = [13, 12, 11, 10, 9, 8, 7, 6, 5];
export const ROWS_DOWN = [24, 22, 20, 18, 16, 14, 12, 10, 8];
export const NORMAL_SIZE = 4;

export const colSepAt = (i: number, textWidthCm: number) => textWidthCm / COLS_ACROSS[i];
export const rowSepAt = (i: number, textHeightCm: number) => textHeightCm / ROWS_DOWN[i];
/** The slider step nearest to a size. */
export function sizeStep(sep: number, total: number, counts: number[]): number {
  let best = 0;
  counts.forEach((n, i) => {
    if (Math.abs(total / n - sep) < Math.abs(total / counts[best] - sep)) best = i;
  });
  return best;
}

/** Normal size: nine empty cells across the text width, sixteen down its height. */
export function emptyDiagram(textWidthCm = 15.9, textHeightCm = 23.9): Diagram {
  return { lattice: "square", colSep: colSepAt(NORMAL_SIZE, textWidthCm), rowSep: rowSepAt(NORMAL_SIZE, textHeightCm), font: "", cells: [], arrows: [] };
}

/** The diagram's text size set to `font`; cells with a size of their own move
 *  by the same number of steps (so the Text slider changes them too). */
export function withFont(d: Diagram, font: FontSize): Diagram {
  const delta = FONT_SIZES.indexOf(font) - FONT_SIZES.indexOf(d.font);
  if (!delta) return { ...d, font };
  const last = FONT_SIZES.length - 1;
  const cells = d.cells.map((c) => {
    if (c.font === undefined) return c;
    const f = FONT_SIZES[Math.max(0, Math.min(last, FONT_SIZES.indexOf(c.font) + delta))];
    return { ...c, font: f === font ? undefined : f };
  });
  return { ...d, font, cells };
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

/** Size presets: a slider step (both seps) and a text size. */
export const SIZE_PRESETS: { name: string; step: number; font: FontSize }[] = [
  { name: "Small", step: 2, font: "\\footnotesize" },
  { name: "Normal", step: NORMAL_SIZE, font: "" },
  { name: "Large", step: 6, font: "\\large" },
];

export function newArrow(from: string, to: string, style: ArrowStyle = DEFAULT_ARROW_STYLE): DiagArrow {
  return { id: newId(), from, to, style: { ...style }, labels: {}, pos: 50, offset: 0, curve: 0, shorten: [0, 100] };
}

export const cellAt = (d: Diagram, r: number, c: number) => d.cells.find((x) => x.r === r && x.c === c);

/** Is (r, c) a place for a cell on this lattice? */
export const validRC = (d: Pick<Diagram, "lattice">, r: number, c: number) => d.lattice === "square" || (((r + c) % 2) + 2) % 2 === 0;

/** Drop cells that hold nothing and have no arrows; drop arrows whose cells went. */
export function tidy(d: Diagram): Diagram {
  const ids = new Set(d.cells.map((c) => c.id));
  const arrows = d.arrows.filter((a) => ids.has(a.from) && ids.has(a.to));
  const used = new Set(arrows.flatMap((a) => [a.from, a.to]));
  const cells = d.cells.filter((c) => c.text.trim() !== "" || used.has(c.id));
  if (cells.length === d.cells.length && arrows.length === d.arrows.length) return d;
  return { ...d, cells, arrows };
}

/** Remove cells and arrows by id (arrows of removed cells go too). */
export function removeIds(d: Diagram, ids: Set<string>): Diagram {
  const cells = d.cells.filter((c) => !ids.has(c.id));
  const left = new Set(cells.map((c) => c.id));
  const arrows = d.arrows.filter((a) => !ids.has(a.id) && left.has(a.from) && left.has(a.to));
  return tidy({ ...d, cells, arrows });
}

/** Move cells by (dr, dc). Cells landing on another cell are refused (null). */
export function moveCells(d: Diagram, ids: Set<string>, dr: number, dc: number): Diagram | null {
  if (!dr && !dc) return d;
  if (d.lattice === "hex" && (((dr + dc) % 2) + 2) % 2 !== 0) return null;
  const moved = d.cells.map((c) => (ids.has(c.id) ? { ...c, r: c.r + dr, c: c.c + dc } : c));
  const seen = new Set<string>();
  for (const c of moved) {
    const k = c.r + "," + c.c;
    if (seen.has(k)) return null;
    seen.add(k);
  }
  return { ...d, cells: moved };
}

/** Switch lattice: square (r, c) <-> hexagonal (r, 2c + (r mod 2)). */
export function setLattice(d: Diagram, lattice: Diagram["lattice"]): Diagram {
  if (d.lattice === lattice) return d;
  const odd = (r: number) => ((r % 2) + 2) % 2;
  const cells = d.cells.map((c) => (lattice === "hex" ? { ...c, c: 2 * c.c + odd(c.r) } : { ...c, c: Math.floor((c.c - odd(c.r)) / 2) }));
  return { ...d, lattice, cells };
}

/** A label's text as typed in the panel, for a target id. Targets: a cell
 *  ("cell:<id>") or an arrow's label ("lab:<arrow id>:<slot>"). */
export type EditTarget = { kind: "cell"; id: string } | { kind: "label"; id: string; slot: LabelSlot };

export function parseTarget(t: string | null): EditTarget | null {
  if (!t) return null;
  if (t.startsWith("cell:")) return { kind: "cell", id: t.slice(5) };
  const m = /^lab:(.+):(left|mid|right)$/.exec(t);
  return m ? { kind: "label", id: m[1], slot: m[2] as LabelSlot } : null;
}

export function targetText(d: Diagram, t: EditTarget): string | null {
  if (t.kind === "cell") return d.cells.find((c) => c.id === t.id)?.text ?? null;
  const a = d.arrows.find((x) => x.id === t.id);
  return a ? (a.labels[t.slot]?.text ?? "") : null;
}

export function withTargetText(d: Diagram, t: EditTarget, text: string): Diagram {
  if (t.kind === "cell") return { ...d, cells: d.cells.map((c) => (c.id === t.id ? { ...c, text } : c)) };
  return {
    ...d,
    arrows: d.arrows.map((a) => (a.id === t.id ? { ...a, lastLabel: t.slot, labels: { ...a.labels, [t.slot]: { ...(a.labels[t.slot] ?? {}), text } } } : a)),
  };
}

/** After an edit: empty labels go; empty cells without arrows go. */
export function finishEdit(d: Diagram, t: EditTarget): Diagram {
  if (t.kind === "label") {
    return {
      ...d,
      arrows: d.arrows.map((a) => {
        if (a.id !== t.id || (a.labels[t.slot]?.text ?? "").trim() !== "") return a;
        const labels = { ...a.labels };
        delete labels[t.slot];
        return { ...a, labels };
      }),
    };
  }
  // A cell with nothing in it can't stay: it goes, or (with arrows) becomes a \bullet, as in quiver.
  const cell = d.cells.find((c) => c.id === t.id);
  if (cell && cell.text.trim() === "" && d.arrows.some((a) => a.from === cell.id || a.to === cell.id)) {
    return { ...d, cells: d.cells.map((c) => (c.id === cell.id ? { ...c, text: "\\bullet" } : c)) };
  }
  return tidy(d);
}
