// Feedback round 15 (2026-12-07): diagram mode, and lines above fills.
import { describe, expect, it } from "vitest";

describe("lines stay above fills", async () => {
  const { regionAt } = await import("../../src/model/region");
  const { linkedFill, fillIndex, restrokesAfter } = await import("../../src/model/fills");
  const { sceneToTikz, sceneToPicture } = await import("../../src/tikz/export");
  const { DEFAULT_STYLE } = await import("../../src/model/types");
  type Obj = import("../../src/model/types").Obj;
  const circle = (id: string, x: number, y: number, r = 1.2): Obj => ({ id, type: "ellipse", style: { ...DEFAULT_STYLE }, c: { x, y }, rx: r, ry: r, rot: 0 });
  const middle = { x: 0, y: 0 };

  it("a fill in front of a filled circle has that circle's line drawn again after it", () => {
    const objs = [circle("a", 0, 0.7), circle("b", -0.6, -0.35), circle("c", 0.6, -0.35)];
    objs[0] = { ...objs[0], style: { ...objs[0].style, fill: "yellow" } };
    const r = regionAt(objs, middle)!;
    const i = fillIndex(objs, r, middle);
    const f = linkedFill(r, middle, { fill: "red!30" }, "f");
    const all = [...objs.slice(0, i), f, ...objs.slice(i)];
    const again = restrokesAfter(all, i);
    expect(again.map((o) => o.id)).toEqual(["a"]);
    expect(again[0].style.fill).toBeNull();
    expect(again[0].style.stroke).toBe("black");
    const t = sceneToTikz({ version: 1, objects: all }).split("\n");
    const fillLine = t.findIndex((l) => l.includes("fill=red!30"));
    expect(fillLine).toBeGreaterThan(0);
    // After the fill: a stroke-only copy of circle a.
    expect(t[fillLine + 1]).toMatch(/ellipse/);
    expect(t[fillLine + 1]).not.toMatch(/fill=/);
    expect(sceneToPicture({ version: 1, objects: all })).toContain("fill=red!30");
    // Nothing extra without linked fills.
    expect(restrokesAfter(objs, 0)).toEqual([]);
  });
});

describe("diagram sizes", async () => {
  const { Layout } = await import("../../src/diagram/layout");
  const { emptyDiagram, colSepAt, rowSepAt, sizeStep, COLS_ACROSS, ROWS_DOWN, NORMAL_SIZE } = await import("../../src/diagram/model");
  it("nine steps, normal in the middle; cells never shrink below an empty one", () => {
    expect(COLS_ACROSS).toHaveLength(9);
    expect(ROWS_DOWN).toHaveLength(9);
    expect(NORMAL_SIZE).toBe(4);
    expect(colSepAt(0, 15.9)).toBeGreaterThan(1.2);
    expect(colSepAt(8, 15.9)).toBeLessThan(4.1);
    // Whole numbers of cells across / down (so the page marks fall on edges); even down.
    expect(ROWS_DOWN.every((n) => n % 2 === 0)).toBe(true);
    expect(sizeStep(colSepAt(6, 14), 14, COLS_ACROSS)).toBe(6);
    const d = { ...emptyDiagram(14, 20), cells: [{ id: "a", r: 0, c: 0, text: "\\bullet" }, { id: "b", r: 1, c: 1, text: "X" }] };
    const small = new Layout(d, { cell: () => ({ w: 0.1, h: 0.1 }), label: () => null });
    expect(small.cu(0)).toBeCloseTo(d.colSep);
    expect(small.ru(0)).toBeCloseTo(d.rowSep);
    expect(small.x(1) - small.x(0)).toBeCloseTo(d.colSep);
    const big = new Layout(d, { cell: () => ({ w: 3, h: 2 }), label: () => null });
    expect(big.cu(0)).toBeGreaterThan(d.colSep);
    expect(big.ru(0)).toBeGreaterThan(d.rowSep);
    expect(rowSepAt(NORMAL_SIZE, 20)).toBeCloseTo(d.rowSep);
  });
});

describe("arrow labels are their own things", async () => {
  const { Layout } = await import("../../src/diagram/layout");
  const { diagramToTikzcd } = await import("../../src/diagram/export");
  const { emptyDiagram, newArrow } = await import("../../src/diagram/model");
  it("each label has its own place, colour and size in the tikz-cd", () => {
    const a = { ...newArrow("a", "b"), labels: { left: { text: "f", pos: 30, color: "red", size: 1 as const }, mid: { text: "g" } } };
    const d = { ...emptyDiagram(14), cells: [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 1, text: "B" }], arrows: [a] };
    const L = new Layout(d, { cell: () => ({ w: 0.3, h: 0.3 }), label: () => ({ w: 0.2, h: 0.2 }) });
    const t = diagramToTikzcd(d, L);
    expect(t).toContain('"\\textstyle f"{pos=0.3,text=red}');
    expect(t).toContain('"g"{description}');
    const g = L.arrow(a)!;
    expect(g.labels.find((l) => l.slot === "left")!.c.x).toBeLessThan(g.labels.find((l) => l.slot === "mid")!.c.x);
  });
});
