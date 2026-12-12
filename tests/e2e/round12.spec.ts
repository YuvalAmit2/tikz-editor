// UI tests for the twelfth round: the wavy-by-default bug, typing in the label
// editor like the LaTeX editor, dots that group with their object, ⌘⇧B reports,
// regular polygons by corner or side, ⇧ leniency, pieces (Tab, box that takes
// a piece), the lasso, no V for Select, and the wave slider.
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

async function setup(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const kinds = { points: true, midpoints: true, centres: true, intersections: true, onObjects: true, guides: true };
    const clean = { ...s.get().settings, preamble: "\\usepackage{amssymb}", preambleFile: "", documentClass: "\\documentclass[11pt]{article}", presets: [], recognizeShapes: true, showGrid: true, snapToGrid: true, snapToObjects: true, snapKinds: kinds, returnToSelect: true, gridSize: 0.25, snippetFile: "", toolKeys: {}, customColors: [], enterCommitsLabel: true };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings: clean } }) });
    s.set({ settings: { ...clean, snapToGrid: false, snapToObjects: false, recognizeShapes: false }, view: { cx: 0, cy: 0, zoom: 40 }, selection: [], tool: "select", style: { stroke: "black", width: 0.6, dash: "solid", fill: null, arrowStart: false, arrowEnd: false } });
  });
}

async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + x * 40, b.y + b.height / 2 - y * 40];
}
const objs = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.objects);
const state = (page: Page, f: string) => page.evaluate(`(() => { const s = window.__store.get(); return ${f}; })()`);
const commit = (page: Page, objects: unknown[], selection: string[] = []) =>
  page.evaluate(([objects, selection]) => {
    const s = (window as any).__store;
    const style = { ...s.get().style };
    s.commit({ version: 1, objects: (objects as any[]).map((o) => ({ style, ...o })) }, { selection });
  }, [objects, selection] as const);

const line = { id: "a", type: "path", pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }], closed: false };
const square = { id: "sq", type: "path", closed: true, pts: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }] };

test("curly bug: taking the wave off a selected line doesn't leave new objects wavy", async ({ page }) => {
  await setup(page);
  await commit(page, [line], ["a"]);
  // Wavy, then solid again, with the line selected (what curly-bug.tikz went through).
  await page.getByTestId("line-snake").click();
  expect((await objs(page))[0].style.wave).toBe("snake");
  await page.getByTestId("line-solid").click();
  expect((await objs(page))[0].style.wave).toBeUndefined();
  expect(await state(page, "s.style.wave")).toBeUndefined();
  // Anything drawn next is plain.
  await page.evaluate(() => (window as any).__store.set({ selection: [] }));
  await page.getByTestId("tool-line").click();
  await page.mouse.move(...(await at(page, -3, 2)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 0, 2)), { steps: 4 });
  await page.mouse.up();
  const made = (await objs(page)).find((o: any) => o.id !== "a");
  expect(made.style.wave).toBeUndefined();
});

test("curly bug: the real curly-bug.tikz scene and settings don't make new lines wavy", async ({ page }) => {
  await setup(page);
  const file = path.join(os.homedir(), "latex/feedback/.run/curly-bug.tikz.orig"); // the author's copy
  test.skip(!existsSync(file), "pristine copy not around");
  const text = readFileSync(file, "utf8");
  const ok = await page.evaluate(async ([text, url]) => {
    const m = await import(url);
    const s = (window as any).__store;
    const scene = m.tikzToScene(text);
    s.commit(scene, { selection: [scene.objects[2].id] });
    const a = await import(/* @vite-ignore */ "/src/actions.ts" as string);
    // The wavy line goes through snake -> solid, as in the bug.
    a.applyStyle({ dash: "solid", wave: "snake" });
    const out = { before: s.get().style.wave === "snake" ? undefined : "x" };
    a.applyStyle({ dash: "solid" });
    return { ...out, after: s.get().style.wave, obj: s.get().scene.objects[2].style.wave };
  }, [text, "/src/tikz/export.ts"] as const);
  expect(ok).toEqual({ before: undefined, after: undefined, obj: undefined });
});

test("new installs start with line thickness 4 (semithick)", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  expect(await state(page, "s.style.width")).toBe(0.6);
});

test("an empty text box is drawn with a dashed grey outline", async ({ page }) => {
  await setup(page);
  await page.getByTestId("tool-text").click();
  await page.mouse.click(...(await at(page, 1, 1)));
  const box = page.getByTestId("empty-label");
  await expect(box).toHaveCount(1);
  await expect(box).toHaveAttribute("stroke-dasharray", /.+/);
  await expect(box).toHaveAttribute("stroke", "#8a8a8a");
});

test("the Point tool has no menu; its looks are in the style panel", async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId("point-looks")).toHaveCount(0);
  await page.getByTestId("tool-point").click();
  await page.getByTestId("point-look-htick").click();
  expect(await state(page, "s.pointLook")).toBe("htick");
  await page.mouse.click(...(await at(page, 3, 3)));
  const d = (await objs(page))[0];
  expect(d).toMatchObject({ type: "point", look: "tick", angle: 0 });
  // Picking a look with a dot selected changes that dot.
  await page.getByTestId("point-look-dot").click();
  expect((await objs(page))[0].look).toBeUndefined();
});

test("a dot placed on an object is grouped with it; an orthogonal dash re-angles when the group turns", async ({ page }) => {
  await setup(page);
  await commit(page, [line]);
  await page.getByTestId("tool-point").click();
  await page.getByTestId("point-look-normal").click();
  await page.mouse.click(...(await at(page, 2, 0)));
  let [l, d] = await objs(page);
  expect(d.group).toBeTruthy();
  expect(l.group).toBe(d.group);
  expect(d.across).toBe(true);
  expect(((d.angle % 180) + 180) % 180).toBeCloseTo(90, 3);
  // Moving the line moves the dot.
  await page.mouse.click(...(await at(page, 0.5, 0)));
  expect(await state(page, "s.selection.length")).toBe(2);
  await page.keyboard.press("ArrowUp");
  [l, d] = await objs(page);
  expect(d.p.y).toBeCloseTo(l.pts[0].y, 5);
  // Turning the group a quarter turn leaves the dash square to the line.
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const a = await import(/* @vite-ignore */ "/src/actions.ts" as string);
    s.set({ selection: ["a", s.get().scene.objects[1].id] });
    a.rotate90(1);
  });
  [l, d] = await objs(page);
  expect(Math.abs(l.pts[0].x - l.pts[1].x)).toBeLessThan(1e-6);
  const a = ((d.angle % 180) + 180) % 180;
  expect(Math.min(a, 180 - a)).toBeCloseTo(0, 3);
});

test("⌘⇧B saves a bug report folder and says so", async ({ page }) => {
  await setup(page);
  await commit(page, [line]);
  await page.keyboard.press("Meta+Shift+b");
  await expect(page.getByText(/Report saved/)).toBeVisible();
  const dir = path.join(os.tmpdir(), "tikz-editor-e2e", "reports");
  const reports = readdirSync(dir).filter((n) => n.startsWith("tikz-"));
  expect(reports.length).toBeGreaterThan(0);
  const files = readdirSync(path.join(dir, reports[reports.length - 1]));
  expect(files).toEqual(expect.arrayContaining(["state.json", "scene.json", "trace.json", "figure.tikz"]));
});

test("regular polygon: drag to a corner or to the middle of a side", async ({ page }) => {
  await setup(page);
  const draw = async () => {
    await page.getByTestId("tool-ngon").click();
    await page.mouse.move(...(await at(page, 0, 0)));
    await page.mouse.down();
    await page.mouse.move(...(await at(page, 1, 0)), { steps: 4 });
    await page.mouse.up();
    return (await objs(page)).slice(-1)[0];
  };
  const v = await draw();
  expect(Math.hypot(v.pts[0].x, v.pts[0].y)).toBeCloseTo(1, 1); // the dragged point is a corner
  await page.evaluate(() => (window as any).__store.set({ selection: [] }));
  await page.getByTestId("ngon-kinds").click();
  await page.getByTestId("ngon-by-edge").click();
  await expect(page.getByTestId("ngon-kind-menu")).toHaveCount(0);
  const e = await draw();
  const mid = { x: (e.pts[0].x + e.pts[1].x) / 2, y: (e.pts[0].y + e.pts[1].y) / 2 };
  expect(mid.x).toBeCloseTo(1, 1);
  expect(mid.y).toBeCloseTo(0, 1);
});

test("⇧ leniency: letting go of ⇧ and the mouse together keeps the circle; holding the mouse goes back to the ellipse", async ({ page }) => {
  await setup(page);
  await page.getByTestId("tool-ellipse").click();
  await page.mouse.move(...(await at(page, 0, 0)));
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 2, 1)), { steps: 4 });
  // ⇧ up a split second before the mouse.
  await page.keyboard.up("Shift");
  await page.waitForTimeout(40);
  await page.mouse.up();
  let [c] = await objs(page);
  expect(c.rx).toBeCloseTo(c.ry, 5);
  // Again, but the mouse stays down: after the grace period it's an ellipse, without moving.
  await page.evaluate(() => (window as any).__store.commit({ version: 1, objects: [] }, { selection: [] }));
  await page.getByTestId("tool-ellipse").click();
  await page.mouse.move(...(await at(page, 0, 0)));
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 2, 1)), { steps: 4 });
  await page.keyboard.up("Shift");
  await page.waitForTimeout(400);
  await page.mouse.up();
  [c] = await objs(page);
  expect(c.rx).toBeCloseTo(2, 0);
  expect(c.ry).toBeCloseTo(1, 0);
});

test("Tab picks the pieces of an object, the nearest to the click first; a box that takes one piece selects it", async ({ page }) => {
  await setup(page);
  await commit(page, [square]);
  await page.mouse.click(...(await at(page, 2, 1.5))); // the right side
  await page.keyboard.press("Tab");
  const first = (await state(page, "s.pieceSel")) as any;
  expect(first.id).toBe("sq");
  // The right side is the second piece: it was chosen.
  const at1 = first.ats[0];
  expect(at1).toBeGreaterThan(1);
  expect(at1).toBeLessThan(2);
  await page.keyboard.press("Tab");
  expect(((await state(page, "s.pieceSel")) as any).ats[0]).toBeGreaterThan(2);
  await page.keyboard.press("Shift+Tab");
  expect(((await state(page, "s.pieceSel")) as any).ats[0]).toBeCloseTo(at1, 5);
  // A box around just the top-left corner region: takes the piece(s) lying wholly inside it.
  await page.evaluate(() => (window as any).__store.set({ selection: [] , pieceSel: null }));
  const [x0, y0] = await at(page, -0.5, 2.5);
  const [x1, y1] = await at(page, 2.5, 1.5);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 6 });
  await page.mouse.up();
  const sel = await state(page, "({ selection: s.selection, piece: s.pieceSel })");
  expect((sel as any).selection).toEqual(["sq"]);
  expect((sel as any).piece.ats.length).toBe(1);
});

test("the lasso: a loop selects what's wholly inside it", async ({ page }) => {
  await setup(page);
  await commit(page, [
    { id: "p", type: "path", pts: [{ x: -1, y: 0 }, { x: 0, y: 0 }], closed: false },
    { id: "q", type: "path", pts: [{ x: 3, y: 3 }, { x: 4, y: 3 }], closed: false },
  ]);
  await page.getByTestId("select-kinds").click();
  await page.getByTestId("select-kind-lasso").click();
  const loop = [[-2, 2], [1.5, 1.5], [1.5, -1.5], [-2, -2]] as const;
  await page.mouse.move(...(await at(page, loop[0][0], loop[0][1])));
  await page.mouse.down();
  for (const [x, y] of loop.slice(1)) await page.mouse.move(...(await at(page, x, y)), { steps: 4 });
  await expect(page.getByTestId("lasso")).toBeVisible();
  await page.mouse.up();
  expect(await state(page, "s.selection")).toEqual(["p"]);
  await expect(page.getByTestId("lasso")).toHaveCount(0);
  await page.getByTestId("select-kinds").click();
  await page.getByTestId("select-kind-box").click();
});

test("V no longer picks the Select tool (Space does)", async ({ page }) => {
  await setup(page);
  await page.getByTestId("tool-line").click();
  await page.keyboard.press("v");
  expect(await state(page, "s.tool")).toBe("line");
  await page.keyboard.press("Escape");
  expect(await state(page, "s.tool")).toBe("select");
});

test("the wavy line has a frequency slider", async ({ page }) => {
  await setup(page);
  await commit(page, [line], ["a"]);
  await page.getByTestId("line-snake").click();
  const count = () => page.evaluate(async (u) => (await import(u)).waved((window as any).__store.get().scene.objects[0]).pts.length, "/src/model/wave.ts");
  const n1 = await count();
  await page.getByTestId("wave-freq").fill("2");
  expect((await objs(page))[0].style.waveFreq).toBe(2);
  expect(await count()).toBeGreaterThan(n1 * 1.6);
});

// ------------------------------------------------------------ typing in the label editor

async function editor(page: Page) {
  await setup(page);
  await page.getByTestId("tool-text").click();
  await page.mouse.click(...(await at(page, 0, 0)));
  await page.waitForFunction(() => (window as any).__store.get().editingLabel);
  const ed = page.getByTestId("label-editor");
  await ed.click();
  return ed;
}
const text = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.objects.find((o: any) => o.type === "label")?.text);

test("label editor: pairs, padding with a space, stepping out with Tab", async ({ page }) => {
  await editor(page);
  await page.keyboard.type("$");
  expect(await text(page)).toBe("$$");
  await page.keyboard.type("x");
  await page.keyboard.press("Tab"); // out of the pair
  await page.keyboard.type("(");
  expect(await text(page)).toBe("$x$()");
  await page.keyboard.press("Backspace"); // both parens
  expect(await text(page)).toBe("$x$");
  // A space right after a new pair pads both sides.
  await page.keyboard.type("[ ");
  expect(await text(page)).toBe("$x$[  ]");
  await page.keyboard.type("a]"); // typing the closer steps over it
  expect(await text(page)).toBe("$x$[ a ]");
});

test("label editor: ^ and _ bring braces, Backspace takes just the braces, \\{ pairs", async ({ page }) => {
  await editor(page);
  await page.keyboard.type("x^");
  expect(await text(page)).toBe("x^{}");
  await page.keyboard.type("2");
  await page.keyboard.press("Tab");
  await page.keyboard.type("_");
  expect(await text(page)).toBe("x^{2}_{}");
  await page.keyboard.press("Backspace"); // just the braces
  expect(await text(page)).toBe("x^{2}_");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("\\{");
  expect(await text(page)).toBe("x^{2}\\{\\}");
  await page.keyboard.press("Shift+Backspace");
  expect(await text(page)).toBe("x^{2}\\\\}");
});
