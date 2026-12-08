// Round 16 (2026-12-07): fixes from the bug hunt.
import { describe, expect, it } from "vitest";

describe("linked fills never jump to a neighbouring region (Live Paint)", async () => {
  const { regionAt, inside } = await import("../../src/model/region");
  const { followFills, linkedFill, outlineOf, polyArea } = await import("../../src/model/fills");
  const { DEFAULT_STYLE } = await import("../../src/model/types");
  type Obj = import("../../src/model/types").Obj;
  type Scene = import("../../src/model/types").Scene;
  const circle = (id: string, x: number, y: number, r = 1.2): Obj => ({ id, type: "ellipse", style: { ...DEFAULT_STYLE }, c: { x, y }, rx: r, ry: r, rot: 0 });
  const shapes = () => [circle("a", 0, 0.7), circle("b", -0.6, -0.35), circle("c", 0.6, -0.35)];
  /** A point inside exactly these circles. */
  function pointIn(objs: Obj[], want: string[]) {
    for (let x = -2; x <= 2; x += 0.05)
      for (let y = -2; y <= 2; y += 0.05) {
        const p = { x, y };
        const ins = objs.filter((o) => inside(p, outlineOf(o)!)).map((o) => o.id).sort();
        if (ins.join() === [...want].sort().join()) return p;
      }
    throw new Error("no point in " + want);
  }
  function filled() {
    const objs = shapes();
    const fill = (id: string, want: string[], colour: string) => {
      const p = pointIn(objs, want);
      return linkedFill(regionAt(objs, p)!, p, { fill: colour }, id);
    };
    // The tester's four: lens a∩b, a only, a∩b∩c, c only.
    const fills = [fill("red", ["a", "b"], "red"), fill("green", ["a"], "green"), fill("yellow", ["a", "b", "c"], "yellow"), fill("orange", ["c"], "orange")];
    return { version: 1 as const, objects: [...fills, ...objs] } as Scene;
  }
  const moveB = (s: Scene, x: number): Scene => ({ ...s, objects: s.objects.map((o) => (o.id === "b" ? { ...(o as any), c: { x, y: -0.35 } } : o)) });
  const get = (s: Scene, id: string) => s.objects.find((o) => o.id === id) as any;
  const holders = (s: Scene, f: any) => s.objects.filter((o) => o.type === "ellipse" && inside(f.fillOf.at, outlineOf(o)!)).map((o) => o.id).sort();

  it("dragging circle b away: fills whose region is gone are hidden, then dropped; the others stay on their own regions", () => {
    const start = filled();
    // A drag: many small steps (previews), then the commit from the start.
    let cur = start;
    for (let k = 1; k <= 20; k++) cur = followFills(moveB(start, -0.6 + 0.5 * k), cur, false, cur);
    expect(get(cur, "red").fillOf.lost).toBeTruthy();
    expect(get(cur, "yellow").fillOf.lost).toBeTruthy();
    const done = followFills(moveB(start, 9.4), start, true, cur);
    expect(get(done, "red")).toBeUndefined();
    expect(get(done, "yellow")).toBeUndefined();
    const green = get(done, "green"), orange = get(done, "orange");
    expect(green.fillOf.lost).toBeUndefined();
    expect(holders(done, green)).toEqual(["a"]);
    expect(holders(done, orange)).toEqual(["c"]);
    // Each outline lies in its own region (a's outside c, c's outside a).
    const ca = outlineOf(get(done, "c"))!, aa = outlineOf(get(done, "a"))!;
    const mid = (poly: any[]) => ({ x: poly.reduce((t, p) => t + p.x, 0) / poly.length, y: poly.reduce((t, p) => t + p.y, 0) / poly.length });
    expect(inside(mid(outlineOf(green)!), ca)).toBe(false);
    expect(inside(mid(outlineOf(orange)!), aa)).toBe(false);
    expect(polyArea(outlineOf(green)!)).toBeGreaterThan(0.5);
  });

  it("dragging back before letting go brings the hidden fill back", () => {
    const start = filled();
    let cur = start;
    for (let k = 1; k <= 10; k++) cur = followFills(moveB(start, -0.6 + 0.6 * k), cur, false, cur);
    expect(get(cur, "red").fillOf.lost).toBeTruthy();
    for (let k = 9; k >= 0; k--) cur = followFills(moveB(start, -0.6 + 0.6 * k), cur, false, cur);
    expect(get(cur, "red").fillOf.lost).toBeUndefined();
    expect(holders(cur, get(cur, "red"))).toEqual(["a", "b"]);
    const done = followFills(moveB(start, -0.6), start, true, cur);
    expect(get(done, "red")).toBeTruthy();
  });

  it("deleting a circle takes the fills around it along (one commit, so one undo)", () => {
    const start = filled();
    const del = { ...start, objects: start.objects.filter((o) => o.id !== "a") };
    const done = followFills(del, start, true, start);
    // red, green, yellow touch a; orange (c only) is bounded by a too.
    for (const id of ["red", "green", "yellow"]) expect(get(done, id)).toBeUndefined();
  });

  it("two fills never end on one region: when their regions merge, the larger one's fill keeps it", () => {
    const rect: Obj = { id: "r", type: "path", style: { ...DEFAULT_STYLE }, pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }], closed: true } as Obj;
    const line = (x: number): Obj => ({ id: "l", type: "path", style: { ...DEFAULT_STYLE }, pts: [{ x, y: -1 }, { x, y: 3 }], closed: false } as Obj);
    const objs = [rect, line(1.2)];
    const left = linkedFill(regionAt(objs, { x: 0.5, y: 1 })!, { x: 0.5, y: 1 }, { fill: "red" }, "L");
    const right = linkedFill(regionAt(objs, { x: 3, y: 1 })!, { x: 3, y: 1 }, { fill: "blue" }, "R");
    const start = { version: 1 as const, objects: [left, right, ...objs] } as Scene;
    const moved = { ...start, objects: start.objects.map((o) => (o.id === "l" ? line(7) : o)) };
    const done = followFills(moved, start, true, start);
    const fills = done.objects.filter((o) => (o as any).fillOf);
    expect(fills.map((o) => o.id)).toEqual(["R"]);
  });
});
