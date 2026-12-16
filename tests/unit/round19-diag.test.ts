// Diagram round 19: click opens the last-edited label, a smaller arrowhead
// (editor and export agree), labels lengthen arrows, bug-report gate.
import { describe, expect, it } from "vitest";
import { defaultLabelSlot } from "../../src/diagram/actions";
import { EDITOR_TIPS, diagramToFile, diagramToTikzcd, fileToDiagram } from "../../src/diagram/export";
import { Layout, type Measure } from "../../src/diagram/layout";
import { TIP, emptyDiagram, newArrow, withTargetText, type Diagram } from "../../src/diagram/model";

const M = (lw = 0.2): Measure => ({ cell: () => ({ w: 0.3, h: 0.3 }), label: (a, s) => ({ w: lw * (a.labels[s]?.text.length ?? 1), h: 0.25 }) });

function two(text: string, dr = 0, dc = 1): Diagram {
  const d = emptyDiagram(15.9, 23.9);
  d.cells = [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: dr, c: dc, text: "B" }];
  const ar = newArrow("a", "b");
  ar.labels = { left: { text } };
  d.arrows = [ar];
  return d;
}

describe("round 19 diagrams", () => {
  it("a click opens the label written in last", () => {
    let d = two("f");
    d.arrows[0].labels.right = { text: "g" };
    expect(defaultLabelSlot(d.arrows[0])).toBe("left");
    d = withTargetText(d, { kind: "label", id: d.arrows[0].id, slot: "right" }, "gg");
    expect(defaultLabelSlot(d.arrows[0])).toBe("right");
    d = withTargetText(d, { kind: "label", id: d.arrows[0].id, slot: "left" }, "ff");
    expect(defaultLabelSlot(d.arrows[0])).toBe("left");
    // a deleted label is not opened
    const e = { ...d.arrows[0], lastLabel: "mid" as const };
    expect(defaultLabelSlot(e)).toBe("left");
    // survives save / reopen
    expect(fileToDiagram(diagramToFile(d, new Layout(d, M())))!.arrows[0].lastLabel).toBe("left");
  });

  it("the arrowhead is smaller than before, and the export says the same size", () => {
    expect(TIP.len[0]).toBeLessThan(2.2);
    expect(TIP.len[1]).toBeLessThan(3.5);
    expect(TIP.half[0]).toBeLessThan(1.6);
    const tip = EDITOR_TIPS[0];
    expect(tip).toContain(`length=${TIP.len[0]}pt ${TIP.len[1]}`);
    expect(tip).toContain(`width=${2 * TIP.half[0]}pt ${2 * TIP.half[1]}`);
  });

  it("a wide label lengthens its arrow: the gap between columns grows", () => {
    const short = new Layout(two("f"), M());
    const long = two("a very long label indeed");
    const L = new Layout(long, M());
    expect(L.x(1) - L.x(0)).toBeGreaterThan(short.x(1) - short.x(0) + 1);
    const g = L.arrow(long.arrows[0])!;
    expect(g.length).toBeGreaterThan(0.2 * 24); // as long as the label is wide
    // and the export has the bigger gap
    const t = diagramToTikzcd(long, L);
    const gap = parseFloat(/&\[([\d.]+)cm,between origins\]/.exec(t)![1]);
    expect(gap).toBeCloseTo(L.x(1) - L.x(0), 1);
    expect(gap).toBeGreaterThan(5);
    // save / reopen gives the same layout
    const back = fileToDiagram(diagramToFile(long, L))!;
    const L2 = new Layout(back, M());
    expect(L2.x(1) - L2.x(0)).toBeCloseTo(L.x(1) - L.x(0), 6);
  });

  it("a wide label on a vertical arrow grows the row gap only as far as its height needs", () => {
    const tall = new Layout(two("f", 1, 0), M());
    expect(tall.x(0)).toBe(0);
    const d = two("f", 1, 0);
    d.arrows[0].labels.left = { text: "x" };
    const L = new Layout(d, { cell: () => ({ w: 0.3, h: 0.3 }), label: () => ({ w: 0.3, h: 4 }) });
    expect(L.y(0) - L.y(1)).toBeGreaterThan(4);
  });

  it("an arrow whose label fits changes nothing", () => {
    const d = two("f");
    const L = new Layout(d, M());
    expect(L.x(1) - L.x(0)).toBeCloseTo(d.colSep, 6);
  });
});
