// Diagrams (.diag): layout, tikz-cd export, and compiling the export with
// tikzfig.sty (lualatex).
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Layout, type Measure } from "../../src/diagram/layout";
import { diagramToFile, diagramToPaste, fileToDiagram, tipKeys } from "../../src/diagram/export";
import { emptyDiagram, moveCells, newArrow, removeIds, setLattice, type DTip, type Diagram } from "../../src/diagram/model";

const M: Measure = { cell: (c) => ({ w: 0.2 * c.text.length, h: 0.3 }), label: () => ({ w: 0.2, h: 0.2 }) };

function sample(): Diagram {
  const d = emptyDiagram(14);
  d.cells = [
    { id: "a", r: 0, c: 0, text: "A" },
    { id: "b", r: 0, c: 2, text: "B" },
    { id: "c", r: 1, c: 0, text: "C", color: "red" },
    { id: "e", r: 1, c: 2, text: "" },
  ];
  const f = newArrow("a", "b");
  f.labels = { left: { text: "f" }, right: { text: "g", along: true }, mid: { text: "h" } };
  f.pos = 30;
  const g = newArrow("a", "c");
  g.style = { ...g.style, start: "hook", end: "twohead", line: "dashed", color: "blue", width: 0.8 };
  g.curve = 2;
  g.offset = -1;
  const h = newArrow("c", "e");
  h.style = { ...h.style, start: "twohead", end: "bar", line: "squiggly" };
  h.shorten = [10, 80];
  const k = newArrow("b", "e");
  k.style = { ...k.style, line: "double", end: "none" };
  d.arrows = [f, g, h, k];
  return d;
}

describe("diagram layout", () => {
  it("sizes columns by their text, empty ones by col sep", () => {
    const d = sample();
    const L = new Layout(d, M);
    // Column 0 has "A" (0.2 wide): small text doesn't shrink it (round 15); column 1 is empty: colSep.
    expect(L.cu(0)).toBeCloseTo(d.colSep);
    expect(new Layout(d, { ...M, cell: () => ({ w: d.colSep * 2, h: 0.3 }) }).cu(0)).toBeCloseTo(d.colSep * 2.5);
    expect(L.cu(1)).toBeCloseTo(d.colSep);
    expect(L.x(2) - L.x(0)).toBeCloseTo((L.cu(0) + L.cu(2)) / 2 + L.cu(1));
    // Shrinking col sep brings A and B closer.
    const L2 = new Layout({ ...d, colSep: d.colSep / 2 }, M);
    expect(L2.x(2) - L2.x(0)).toBeLessThan(L.x(2) - L.x(0));
    // The default (round 17): 9 empty cells across the text width.
    expect(emptyDiagram(14).colSep * 9).toBeCloseTo(14, 5);
  });

  it("finds cells under points, also on the hexagonal lattice", () => {
    const d = sample();
    const L = new Layout(d, M);
    expect(L.rcAt(L.centre({ r: 1, c: 2 }))).toEqual({ r: 1, c: 2 });
    expect(L.rcAt({ x: L.x(3) + 0.1, y: L.y(-2) })).toEqual({ r: -2, c: 3 });
    const h = setLattice(d, "hex");
    expect(h.cells.every((c) => (c.r + c.c) % 2 === 0)).toBe(true);
    const H = new Layout(h, M);
    const rc = H.rcAt({ x: H.x(1), y: H.y(1) });
    expect((rc.r + rc.c) % 2).toBe(0);
    expect(setLattice(h, "square").cells.map((c) => [c.r, c.c])).toEqual(d.cells.map((c) => [c.r, c.c]));
  });

  it("arrows stop at the text and bend like TikZ", () => {
    const d = sample();
    const L = new Layout(d, M);
    const g = L.arrow(d.arrows[0])!;
    expect(g.bez[0].x).toBeGreaterThan(L.x(0) + 0.1);
    expect(g.bez[3].x).toBeLessThan(L.x(2) - 0.1);
    expect(g.labels.map((l) => l.slot)).toEqual(["left", "mid", "right"]);
    expect(g.labels[0].c.y).toBeGreaterThan(g.labels[1].c.y);
    expect(g.labels[2].c.y).toBeLessThan(g.labels[1].c.y);
    const s = L.arrow(d.arrows[2])!;
    expect(s.t0).toBeGreaterThan(0);
    expect(s.t1).toBeLessThan(1);
  });

  it("moves, deletes and tidies cells", () => {
    const d = sample();
    expect(moveCells(d, new Set(["a"]), 0, 2)).toBeNull(); // onto B
    const m = moveCells(d, new Set(["a"]), -1, 0)!;
    expect(m.cells.find((c) => c.id === "a")).toMatchObject({ r: -1, c: 0 });
    const r = removeIds(d, new Set(["c"]));
    expect(r.cells.map((c) => c.id)).toEqual(["a", "b", "e"]);
    expect(r.arrows.every((a) => a.from !== "c" && a.to !== "c")).toBe(true);
  });
});

describe("tikz-cd export", () => {
  it("uses tikz-cd's own keys", () => {
    expect(tipKeys("none", "arrow", "solid")).toEqual([]);
    expect(tipKeys("hook", "arrow", "solid")).toEqual(["hook"]);
    expect(tipKeys("bar", "twohead", "solid")).toEqual(["maps to", "two heads"]);
    expect(tipKeys("arrow", "arrow", "solid")).toEqual(["leftarrow", "to head"]);
    expect(tipKeys("none", "bar", "solid")).toEqual(["mapsfrom", "no tail"]);
    expect(tipKeys("none", "none", "double")).toEqual(["equals"]);
    const d = sample();
    const t = diagramToPaste(d, new Layout(d, M));
    // Beside the middle label they're pushed out to clear it (round 16).
    expect(t).toMatch(/"f"\{pos=0\.3,inner sep=0\.5ex\+[\d.]+pt\}/);
    expect(t).toMatch(/"g"\{swap,sloped,pos=0\.3,inner sep=0\.5ex\+[\d.]+pt\}/);
    expect(t).toContain('"h"{description,pos=0.3}');
    expect(t).toContain("bend left=30");
    expect(t).toContain("shift left");
    expect(t).toContain("|[text=red]| C");
    expect(t).toContain("% needs \\usetikzlibrary{decorations.pathmorphing}");
  });

  it("round-trips through a .diag file", () => {
    const d = sample();
    const f = diagramToFile(d, new Layout(d, M));
    expect(fileToDiagram(f)).toEqual(d);
  });

  it("compiles with lualatex, through \\tikzfig and pasted", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "diag-"));
    mkdirSync(path.join(dir, "graphics"));
    copyFileSync(path.join(__dirname, "../../tex/tikzfig.sty"), path.join(dir, "tikzfig.sty"));
    const d = sample();
    const L = new Layout(d, M);
    writeFileSync(path.join(dir, "graphics", "sq.diag"), diagramToFile(d, L));
    const h = setLattice(d, "hex");
    writeFileSync(path.join(dir, "graphics", "hx.diag"), diagramToFile(h, new Layout(h, M)));
    // Every combination of ends.
    const tips: DTip[] = ["none", "arrow", "twohead", "hook", "bar"];
    const all = emptyDiagram(14);
    let i = 0;
    for (const s of tips)
      for (const e of tips)
        for (const line of ["solid", "double"] as const) {
          all.cells.push({ id: "s" + i, r: i, c: 0, text: "X" }, { id: "t" + i, r: i, c: 1, text: "Y" });
          const a = newArrow("s" + i, "t" + i);
          a.style = { ...a.style, start: s, end: e, line };
          all.arrows.push(a);
          i++;
        }
    const body = [
      "\\sbox0{\\tikzfig{sq}}\\typeout{W1=\\the\\wd0}",
      "\\sbox0{\\tikzfig[scale=2]{sq}}\\typeout{W2=\\the\\wd0}",
      "\\tikzfig{hx}",
      diagramToPaste(all, new Layout(all, M)).replace(/^%.*\n/, ""),
      diagramToPaste(d, L).replace(/^%.*\n/, ""),
    ].join("\n\n");
    writeFileSync(path.join(dir, "t.tex"), `\\documentclass{article}\\usepackage{tikzfig}\\begin{document}\n${body}\n\\end{document}\n`);
    execFileSync("lualatex", ["-interaction=nonstopmode", "-halt-on-error", "t.tex"], { cwd: dir });
    const log = readFileSync(path.join(dir, "t.log"), "utf8");
    const w1 = parseFloat(log.match(/W1=([\d.]+)pt/)![1]);
    const w2 = parseFloat(log.match(/W2=([\d.]+)pt/)![1]);
    // Twice the gaps: the width grows by the gap between A's and B's centres.
    const gap = (L.x(2) - L.x(0)) * (72.27 / 2.54);
    expect(w2 - w1).toBeGreaterThan(gap * 0.9);
    expect(w2 - w1).toBeLessThan(gap * 1.1);
  }, 60_000);
});
