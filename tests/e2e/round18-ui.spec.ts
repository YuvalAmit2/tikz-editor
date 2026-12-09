// Round 18 (2026-12-09): undo with the object still selected, live box-select highlight,
// library -> style panel, stroke colour layout, uniform cursors, easier arrow clicks.
import { expect, test, type Page } from "@playwright/test";

const Z = 60;
async function setup(page: Page) {
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const clean = { ...s.get().settings, preamble: "\\usepackage{amssymb}", preambleFile: "", documentClass: "\\documentclass[11pt]{article}", presets: [], snippetFile: "", toolKeys: {}, customColors: [], enterCommitsLabel: true, snapToGrid: false, snapToObjects: false, recognizeShapes: false };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings: clean } }) });
    s.set({ settings: clean, selection: [], view: { cx: 0, cy: 0, zoom: 40 } });
  });
}
const get = (page: Page, f: string) => page.evaluate(`(() => { const s = window.__store.get(); return ${f}; })()`);
async function figAt(page: Page, x: number, y: number): Promise<[number, number]> {
  const v = await page.evaluate(() => (window as any).__store.get().view);
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + (x - v.cx) * v.zoom, b.y + b.height / 2 - (y - v.cy) * v.zoom];
}
async function newDiagram(page: Page, z = Z) {
  await page.getByTestId("new-diagram").click();
  await page.evaluate((z) => (window as any).__store.set({ view: { cx: 3, cy: -2, zoom: z } }), z);
}
async function cell(page: Page, r: number, c: number, dx = 0, dy = 0): Promise<[number, number]> {
  const p = await page.evaluate(([r, c]) => (window as any).__diagCentre(r, c), [r, c]);
  return figAt(page, p.x + dx, p.y + dy);
}
async function put(page: Page, cells: [number, number, string][], arrows: [number, number][] = []) {
  await page.evaluate(([cells, arrows]) => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    const cs = (cells as any[]).map(([r, c, text], i) => ({ id: "c" + i, r, c, text }));
    const as = (arrows as any[]).map(([a, b], i) => ({ id: "a" + i, from: "c" + a, to: "c" + b, style: { color: "black", width: 0.6, line: "solid", start: "none", end: "arrow" }, labels: {}, pos: 50, offset: 0, curve: 0, shorten: [0, 100] }));
    s.commit({ ...s.get().scene, diagram: { ...d, cells: cs, arrows: as } });
  }, [cells, arrows] as any);
}
const line = { id: "a", type: "path", pts: [{ x: -2, y: 0 }, { x: 2, y: 0 }], closed: false, style: { stroke: "black", width: 0.6, dash: "solid", fill: null, arrowStart: false, arrowEnd: false } };

test("figure: undo a style change with the line still selected", async ({ page }) => {
  await setup(page);
  await page.evaluate((l) => (window as any).__store.commit({ version: 1, objects: [l] }), line);
  await page.mouse.click(...(await figAt(page, 0, 0)));
  expect(await get(page, "s.selection")).toEqual(["a"]);
  await page.getByTestId("stroke-swatches").getByTitle("red").click();
  expect(await get(page, "s.scene.objects[0].style.stroke")).toBe("red");
  await page.keyboard.press("Meta+z");
  expect(await get(page, "s.scene.objects[0].style.stroke")).toBe("black");
  expect(await get(page, "s.selection")).toEqual(["a"]);
});

test("diagram: undo a colour change with the cell / arrow still selected", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 80);
  await put(page, [[0, 0, "A"], [0, 2, "B"]], [[0, 1]]);
  await page.waitForTimeout(900);
  // Cell: click it (opens its editor), pick a colour, undo.
  await page.mouse.click(...(await cell(page, 0, 0)));
  expect(await get(page, "s.selection")).toEqual(["c0"]);
  await page.getByTestId("cell-swatches").getByTitle("red").click();
  expect(await get(page, "s.scene.diagram.cells[0].color")).toBe("red");
  await page.keyboard.press("Meta+z");
  expect(await get(page, "s.scene.diagram.cells[0].color")).toBeUndefined();
  expect(await get(page, "s.selection")).toEqual(["c0"]);
  // Arrow
  await page.mouse.click(...(await cell(page, 0, 1)));
  expect(await get(page, "s.selection")).toEqual(["a0"]);
  await page.getByTestId("arrow-swatches").getByTitle("red").click();
  expect(await get(page, "s.scene.diagram.arrows[0].style.color")).toBe("red");
  await page.keyboard.press("Meta+z");
  expect(await get(page, "s.scene.diagram.arrows[0].style.color")).toBe("black");
  expect(await get(page, "s.selection")).toEqual(["a0"]);
});

test("box select highlights what it will select while the rectangle grows (figure and diagram)", async ({ page }) => {
  await setup(page);
  const sq = (id: string, x: number) => ({ id, type: "path", pts: [{ x, y: 1 }, { x: x + 1, y: 1 }], closed: false, style: line.style });
  await page.evaluate((o) => (window as any).__store.commit({ version: 1, objects: o }), [sq("p", -3), sq("q", 2)]);
  const [x0, y0] = await figAt(page, -4, 3);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(...(await figAt(page, -1, 0)), { steps: 5 });
  // Still holding: p is selected (highlighted), q not.
  expect(await get(page, "s.selection")).toEqual(["p"]);
  expect(await get(page, "!!s.marquee")).toBe(true);
  await page.mouse.up();
});

test("box select in a diagram highlights while dragging", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 80);
  await put(page, [[0, 0, "A"], [0, 1, "B"], [1, 0, "C"]], [[0, 1]]);
  await page.waitForTimeout(900);
  const a = await cell(page, 1, 1, 0.7, -0.6);
  const b = await cell(page, 0, 0, -0.3, 0.3);
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move(b[0], b[1], { steps: 5 });
  expect(((await get(page, "s.selection")) as string[]).sort()).toEqual(["a0", "c0", "c1", "c2"]);
  await expect(page.getByTestId("cell-selected")).toHaveCount(3);
  await expect(page.getByTestId("arrow-selected")).toHaveCount(1);
  await page.mouse.move(...(await cell(page, 0, 0, 0.5, 0.3)), { steps: 5 });
  expect(await get(page, "s.selection")).toEqual(["c1"]);
  await page.mouse.up();
});

test("the library window gives way to the style panel when you work on the drawing", async ({ page }) => {
  await setup(page);
  await page.evaluate((l) => (window as any).__store.commit({ version: 1, objects: [l] }), line);
  await page.getByTestId("tab-library").click();
  expect(await get(page, "s.side")).toBe("library");
  await page.mouse.click(...(await figAt(page, 0, 0)));
  expect(await get(page, "s.side")).toBe("style");
  await page.getByTestId("tab-library").click();
  await page.mouse.move(...(await figAt(page, -3, 2)));
  await page.mouse.down();
  await page.mouse.up();
  expect(await get(page, "s.side")).toBe("style");
});

test("stroke colours: black, dark grey, light grey, brown, white, picker, then red ... purple; new colours on the third line", async ({ page }) => {
  await setup(page);
  await page.evaluate((l) => (window as any).__store.commit({ version: 1, objects: [l] }), line);
  await page.mouse.click(...(await figAt(page, 0, 0)));
  const sw = page.getByTestId("stroke-swatches");
  const titles = await sw.locator("button").evaluateAll((bs) => bs.map((b) => (b as HTMLElement).title));
  expect(titles.slice(0, 12)).toEqual(["black", "dark grey", "light grey", "brown", "white", "Pick any colour", "red", "orange", "dark yellow", "green", "blue", "purple"]);
  const ys = await sw.locator("button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
  expect(new Set(ys.slice(0, 6)).size).toBe(1);
  expect(new Set(ys.slice(6, 12)).size).toBe(1);
  expect(ys[6]).toBeGreaterThan(ys[0]);
  // A picked colour lands on the third line.
  await page.evaluate(() => { const s = (window as any).__store; s.set({ settings: { ...s.get().settings, customColors: ["{rgb,255:red,10;green,20;blue,30}"] } }); });
  const last = sw.locator("button").last();
  expect(await last.getAttribute("title")).toContain("Your colour");
  expect(await last.evaluate((b) => Math.round(b.getBoundingClientRect().top))).toBeGreaterThan(ys[6]);
  expect(await page.getByTestId("library").count()).toBe(0);
});

test("diagram: same cursor over a cell's text and over an arrow; arrows are easy to hit; no extra hint texts or dots", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 80);
  await put(page, [[0, 0, "A"], [0, 2, "B"]], [[0, 1]]);
  await page.waitForTimeout(900);
  const cur = () => page.getByTestId("canvas").evaluate((e) => getComputedStyle(e).cursor);
  await page.mouse.move(...(await cell(page, 0, 0)));
  const onCell = await cur();
  await page.mouse.move(...(await cell(page, 0, 1)));
  expect(await page.getByTestId("arrow-hover")).toHaveCount(1);
  expect(await cur()).toBe(onCell);
  // 11 px off the line still picks it (the line is horizontal at the arrow's middle).
  const m = await cell(page, 0, 1);
  await page.mouse.move(m[0], m[1] + 11);
  await expect(page.getByTestId("arrow-hover")).toHaveCount(1);
  await page.mouse.move(m[0], m[1] + 20);
  await expect(page.getByTestId("arrow-hover")).toHaveCount(0);
  // The "none" arrowhead button has no dot.
  await page.mouse.click(...m);
  await page.keyboard.press("Escape");
  const none = page.getByTestId("dstart-none");
  await expect(none.locator("circle")).toHaveCount(0);
});
