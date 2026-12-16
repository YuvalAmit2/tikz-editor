// Diagram -> tikz-cd (only standard tikz-cd keys; squiggly lines need
// \usetikzlibrary{decorations.pathmorphing}, which tikzfig.sty loads).
//
// Cells are placed exactly where the editor shows them: the gaps between
// columns and rows are given "between origins" (&[2.1cm,between origins],
// \\[1.7cm,between origins]) with column sep and row sep 0.
//
// A .diag file holds a comment line with the diagram as JSON (so the editor
// can reopen it) and a tikzfigdiagram environment around the tikzcd, whose
// arguments are the natural width and height (cm): \tikzfig{name} inputs it
// and can scale it like a figure (the gaps are in \tikzfigunit).
import { fmt } from "../tikz/export";
import { TIP, labelMathStyle, type DTip, type DiagArrow, type Diagram, type DLine } from "./model";
import { Layout } from "./layout";

export const DIAG_MARKER = "%tikz-editor-diagram ";

const START0: Record<DTip, string> = { none: "tikzcd cap", arrow: "tikzcd to", twohead: "tikzcd double to", bar: "tikzcd bar", hook: "tikzcd right hook" };
const END0: Record<DTip, string> = { none: "tikzcd cap", arrow: "tikzcd to", twohead: "tikzcd double to", bar: "tikzcd bar", hook: "tikzcd left hook" };

/** Redefines tikz-cd's "to" heads as the editor's (TIP in model.ts): two straight barbs, `len` long, `2 x half` wide. */
export const EDITOR_TIPS = [
  `tikzcd to/.tip={Straight Barb[length=${fmt(TIP.len[0])}pt ${fmt(TIP.len[1])},width=${fmt(2 * TIP.half[0])}pt ${fmt(2 * TIP.half[1])},line cap=round,line join=round]}`,
  "tikzcd double to/.tip={tikzcd to[]tikzcd to}",
];

/** tikz-cd keys for the two ends (named keys where tikz-cd has them). */
export function tipKeys(start: DTip, end: DTip, line: DLine, flip = false): string[] {
  const START = flip ? { ...START0, hook: "tikzcd left hook" } : START0;
  const END = flip ? { ...END0, hook: "tikzcd right hook" } : END0;
  const exec = (s: string, e: string) => [`/utils/exec={\\pgfsetarrows{${s}-${e}}}`];
  if (line === "double") {
    const named: Record<string, string> = { "none-arrow": "Rightarrow", "arrow-none": "Leftarrow", "arrow-arrow": "Leftrightarrow", "none-none": "equals", "bar-arrow": "Mapsto", "arrow-bar": "Mapsfrom" };
    const k = named[`${start}-${end}`];
    if (k) return [k];
    const imp = (t: DTip, map: Record<DTip, string>) => (t === "none" ? "tikzcd implies cap" : t === "arrow" ? "tikzcd implies" : t === "bar" ? "tikzcd implies bar" : map[t]);
    return ["Rightarrow", ...exec(imp(start, START), imp(end, END))];
  }
  if (flip && (start === "hook" || end === "hook")) return exec(START[start], END[end]);
  const fixStart: Partial<Record<DTip, string[]>> = { none: ["no tail"], arrow: [], bar: ["maps to"], hook: ["hook"] };
  if (end === "bar" || end === "hook") {
    const f = fixStart[start];
    if (!f) return exec(START[start], END[end]);
    return [end === "bar" ? "mapsfrom" : "hookleftarrow", ...f];
  }
  const s: Record<DTip, string[]> = { none: [], arrow: ["leftarrow"], twohead: ["twoheadleftarrow"], bar: ["maps to"], hook: ["hook"] };
  const out = [...s[start]];
  if (end === "none") out.push("no head");
  else if (end === "twohead") out.push("two heads");
  else if (start === "arrow" || start === "twohead") out.push("to head");
  return out;
}

/** A label's text as a tikz-cd quoted label. */
function quote(t: string): string {
  return /[",\]\[=']/.test(t) ? `"{${t}}"` : `"${t}"`;
}

function arrowOpts(a: DiagArrow, L: Layout, rc: (id: string) => string): string[] {
  const o: string[] = [];
  const geom = a.labels.mid?.text.trim() ? L.arrow(a) : null;
  for (const slot of ["left", "mid", "right"] as const) {
    const l = a.labels[slot];
    if (!l || !l.text.trim()) continue;
    const lo: string[] = [];
    if (slot === "right") lo.push("swap");
    if (slot === "mid") lo.push("description");
    if (l.along) lo.push("sloped");
    const pos = l.pos ?? a.pos;
    if (pos !== 50) lo.push(`pos=${fmt(pos / 100)}`);
    if (l.color && l.color !== a.style.color) lo.push(`text=${l.color}`);
    // Beside a middle label: further out, as in the editor (tikz-cd's 0.5ex and more).
    const push = geom?.labels.find((x) => x.slot === slot)?.push;
    if (push) lo.push(`inner sep=0.5ex+${fmt(push * (72.27 / 2.54))}pt`);
    const text = l.size ? `${labelMathStyle(l.size)} ${l.text.trim()}` : l.text.trim();
    o.push(quote(text) + (lo.length ? `{${lo.join(",")}}` : ""));
  }
  const st = a.style;
  o.push(...tipKeys(st.start, st.end, st.line, !!st.hookFlip));
  if (st.line === "dashed" || st.line === "dotted" || st.line === "squiggly") o.push(st.line);
  if (a.curve) o.push(`bend ${a.curve > 0 ? "left" : "right"}=${fmt(Math.abs(a.curve) * 15)}`);
  if (a.offset) o.push(`shift ${a.offset > 0 ? "right" : "left"}${Math.abs(a.offset) === 1 ? "" : "=" + fmt(Math.abs(a.offset))}`);
  if (a.shorten[0] > 0 || a.shorten[1] < 100) {
    const g = L.arrow(a);
    const len = (g?.length ?? 1) * (72.27 / 2.54); // pt
    if (a.shorten[0] > 0) o.push(`shorten <=${fmt((a.shorten[0] / 100) * len)}pt`);
    if (a.shorten[1] < 100) o.push(`shorten >=${fmt(((100 - a.shorten[1]) / 100) * len)}pt`);
  }
  if (st.color !== "black") o.push(`color=${st.color}`);
  if (Math.abs(st.width - 0.4) > 1e-9) o.push(`line width=${fmt(st.width)}pt`);
  o.push(`from=${rc(a.from)}`, `to=${rc(a.to)}`);
  return o;
}

/** The tikzcd environment. `unit`: what the gaps are measured in ("cm", or
 *  "\\tikzfigunit" in a .diag file). */
export function diagramToTikzcd(d: Diagram, L: Layout, unit = "cm"): string {
  if (!d.cells.length) return "\\begin{tikzcd}\n\\end{tikzcd}";
  const r0 = Math.min(...d.cells.map((c) => c.r));
  const r1 = Math.max(...d.cells.map((c) => c.r));
  const c0 = Math.min(...d.cells.map((c) => c.c));
  const c1 = Math.max(...d.cells.map((c) => c.c));
  const rc = (id: string) => {
    const c = d.cells.find((x) => x.id === id)!;
    return `${c.r - r0 + 1}-${c.c - c0 + 1}`;
  };
  // tikz-cd's own arrowhead (Computer Modern's, curling in at the tips) is smaller
  // and curvier than what the editor draws; the editor's open chevron is the
  // look the user prefers, so the diagram says so itself (same size as the editor's head).
  const env = ["column sep=0pt", "row sep=0pt", ...EDITOR_TIPS];
  if (d.font) env.push(`font=${d.font}`);
  const rows: string[] = [];
  for (let r = r0; r <= r1; r++) {
    const cells = d.cells.filter((c) => c.r === r);
    const last = r === r0 ? c1 : Math.max(c0, ...cells.map((c) => c.c));
    let line = "";
    for (let c = c0; c <= last; c++) {
      if (c > c0) line += r === r0 ? ` &[${fmt(L.x(c) - L.x(c - 1))}${unit},between origins] ` : " & ";
      const cell = cells.find((x) => x.c === c);
      if (!cell || !cell.text.trim()) continue;
      const co: string[] = [];
      if (cell.font) co.push(`font=${cell.font}`);
      if (cell.color && cell.color !== "black") co.push(`text=${cell.color}`);
      line += (co.length ? `|[${co.join(",")}]| ` : "") + cell.text.trim();
    }
    if (r < r1) line += ` \\\\[${fmt(L.y(r) - L.y(r + 1))}${unit},between origins]`;
    rows.push(line.replace(/^ +| +$/g, ""));
  }
  const arrows = d.arrows.filter((a) => L.arrow(a)).map((a) => `\\arrow[${arrowOpts(a, L, rc).join(", ")}]`);
  return [`\\begin{tikzcd}[${env.join(",")}]`, ...rows, ...arrows, "\\end{tikzcd}"].join("\n");
}

/** Natural width and height (cm) between the outermost cell centres. */
function extent(d: Diagram, L: Layout): { w: number; h: number } {
  if (!d.cells.length) return { w: 0, h: 0 };
  const xs = d.cells.map((c) => L.x(c.c));
  const ys = d.cells.map((c) => L.y(c.r));
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export function diagramToFile(d: Diagram, L: Layout): string {
  const { w, h } = extent(d, L);
  return [
    "% Made with TikZ Editor (a diagram). Insert with \\tikzfig{name} (tikzfig.sty).",
    "% Reopen this file in TikZ Editor to change it; edits made here by hand are not read back.",
    DIAG_MARKER + JSON.stringify({ version: 1, diagram: d }),
    `\\begin{tikzfigdiagram}{${fmt(w)}}{${fmt(h)}}`,
    diagramToTikzcd(d, L, "\\tikzfigunit"),
    "\\end{tikzfigdiagram}",
    "",
  ].join("\n");
}

/** What Copy gives: a tikzcd to paste as it is (needs \usepackage{tikz-cd}). */
export function diagramToPaste(d: Diagram, L: Layout): string {
  const lib = d.arrows.some((a) => a.style.line === "squiggly") ? "% needs \\usetikzlibrary{decorations.pathmorphing}\n" : "";
  return lib + diagramToTikzcd(d, L) + "\n";
}

export function fileToDiagram(text: string): Diagram | null {
  for (const line of text.split("\n")) {
    if (!line.startsWith(DIAG_MARKER)) continue;
    try {
      const j = JSON.parse(line.slice(DIAG_MARKER.length));
      if (j && j.version === 1 && j.diagram && Array.isArray(j.diagram.cells)) return j.diagram as Diagram;
    } catch {
      return null;
    }
  }
  return null;
}
