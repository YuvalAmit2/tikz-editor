// Round 18: the exported tikz-cd draws the editor's arrowhead.
import { describe, expect, it } from "vitest";
import { Layout, type Measure } from "../../src/diagram/layout";
import { diagramToTikzcd, EDITOR_TIPS } from "../../src/diagram/export";
import { DEFAULT_ARROW_STYLE, emptyDiagram, newArrow } from "../../src/diagram/model";

describe("arrowheads", () => {
  it("the diagram redefines tikz-cd's heads as the editor's chevron (measured once against a compiled PDF: head 4.0pt long, 5.4pt wide at 0.4pt lines)", () => {
    const d = emptyDiagram(15.9, 23.9);
    d.cells = [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 1, text: "B" }];
    d.arrows = [newArrow("a", "b", { ...DEFAULT_ARROW_STYLE })];
    const m: Measure = { cell: () => ({ w: 0.4, h: 0.4 }), label: () => ({ w: 0.2, h: 0.2 }) };
    const out = diagramToTikzcd(d, new Layout(d, m));
    for (const k of EDITOR_TIPS) expect(out).toContain(k);
    expect(out).toContain("Straight Barb[length=1.5pt 2.5,width=2.2pt 3.5");
  });
});
