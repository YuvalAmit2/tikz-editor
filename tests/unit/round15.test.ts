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
