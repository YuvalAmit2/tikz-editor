// Diagram round 17: sizes, text-width guide, hook flip, empty cells, Text slider.
import { describe, expect, it } from "vitest";
import { Layout, CELL_PAD, type Measure } from "../../src/diagram/layout";
import { tipKeys } from "../../src/diagram/export";
import { COLS_ACROSS, NORMAL_SIZE, emptyDiagram, finishEdit, newArrow, withFont } from "../../src/diagram/model";
import { store } from "../../src/store";
import { pageRegion } from "../../src/ui/Canvas";
import { addArrow, changeArrows, newArrowStyle, setArrowStyle, startDiagram, diagram, commitDiagram } from "../../src/diagram/actions";
import { arrowDirection } from "../../src/diagram/DiagramPanel";

const M: Measure = { cell: (c) => ({ w: 0.3 * c.text.length, h: 0.3 }), label: () => ({ w: 0.2, h: 0.2 }) };

describe("round 17 diagrams", () => {
  it("the normal column sep is nine cells across", () => {
    expect(COLS_ACROSS[NORMAL_SIZE]).toBe(9);
    expect(emptyDiagram(18).colSep).toBeCloseTo(2);
  });

  it("the inner part of a cell is a square, and bigger than before", () => {
    const d = emptyDiagram(15.9, 23.9);
    d.cells = [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 1, text: "ABCDEFG" }];
    const L = new Layout(d, M);
    for (const c of [undefined, d.cells[0], d.cells[1]]) {
      const i = L.inner(0, c ? c.c : 3, c);
      expect(i.maxX - i.minX).toBeCloseTo(i.maxY - i.minY, 9);
    }
    const i = L.inner(0, 0, d.cells[0]);
    expect(i.maxX - i.minX).toBeGreaterThan(0.6);
    expect(i.maxX - i.minX).toBeGreaterThan(0.5 * 1.766 * 0.4); // wider than the old 0.44 minimum
  });

  it("arrows stop CELL_PAD (0.2 cm) from the text box", () => {
    const d = emptyDiagram(15.9, 23.9);
    d.cells = [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 2, text: "B" }];
    d.arrows = [newArrow("a", "b")];
    const L = new Layout(d, M);
    const g = L.arrow(d.arrows[0])!;
    expect(g.bez[0].x - (L.x(0) + 0.15)).toBeCloseTo(CELL_PAD, 6);
    expect(CELL_PAD).toBeGreaterThanOrEqual(0.2);
  });

  it("a flipped hook exports the other way round, and not at all otherwise", () => {
    expect(tipKeys("hook", "arrow", "solid")).toEqual(["hook"]);
    expect(tipKeys("hook", "arrow", "solid", true).join(" ")).toContain("tikzcd left hook");
    expect(tipKeys("none", "hook", "solid", true).join(" ")).toContain("tikzcd right hook");
    expect(tipKeys("none", "arrow", "solid", true)).toEqual(tipKeys("none", "arrow", "solid"));
  });

  it("an emptied cell goes, or becomes a bullet when it has arrows", () => {
    const d = emptyDiagram();
    d.cells = [{ id: "a", r: 0, c: 0, text: "" }, { id: "b", r: 0, c: 1, text: "" }, { id: "c", r: 1, c: 0, text: "C" }];
    d.arrows = [newArrow("a", "c")];
    const a = finishEdit(d, { kind: "cell", id: "a" });
    expect(a.cells.find((c) => c.id === "a")!.text).toBe("\\bullet");
    const b = finishEdit(d, { kind: "cell", id: "b" });
    expect(b.cells.find((c) => c.id === "b")).toBeUndefined();
  });

  it("the Text slider moves cells with a size of their own too", () => {
    const d = emptyDiagram();
    d.cells = [{ id: "a", r: 0, c: 0, text: "A", font: "\\large" }, { id: "b", r: 0, c: 1, text: "B" }];
    const up = withFont(d, "\\large");
    expect(up.font).toBe("\\large");
    expect(up.cells[0].font).toBe("\\Large");
    expect(up.cells[1].font).toBeUndefined();
    expect(withFont(up, "").cells[0].font).toBe("\\large");
    // far down and back: no information is lost when based on the original
    expect(withFont(d, "\\tiny").cells[0].font).toBeDefined();
  });

  it("new arrows always have a blank base and one head; colour is remembered", () => {
    startDiagram();
    setArrowStyle({ start: "hook", end: "twohead", color: "red" });
    expect(newArrowStyle().start).toBe("none");
    expect(newArrowStyle().color).toBe("red");
    store.resetHistory();
    commitDiagram({ ...diagram()!, cells: [{ id: "a", r: 0, c: 0, text: "A" }] });
    addArrow({ r: 0, c: 0 }, { r: 0, c: 2 });
    const a = diagram()!.arrows[0];
    expect(a.style.start).toBe("none");
    expect(a.style.end).toBe("arrow");
    expect(a.style.color).toBe("red");
    store.set({ selection: [a.id] });
    changeArrows((x) => ({ ...x, style: { ...x.style, hookFlip: true } }));
    expect(diagram()!.arrows[0].style.hookFlip).toBe(true);
    const b = diagram()!;
    expect(arrowDirection(b, b.arrows[0])).toBe(0);
  });

  it("the text width guide doesn't move when the first cell is placed", () => {
    startDiagram();
    const before = pageRegion(store.get())!.cx;
    for (const [r, c] of [[0, 0], [2, 3], [-1, -2]]) {
      startDiagram();
      commitDiagram({ ...diagram()!, cells: [{ id: "a", r, c, text: "A" }] });
      expect(pageRegion(store.get())!.cx).toBeCloseTo(before, 6);
    }
  });
});
