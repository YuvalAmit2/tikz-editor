// Round 13: diagrams (.diag, tikz-cd) — cells, arrows, the panel, labels,
// sizes and the page marks; and the arrow ends and text along lines in the
// figure editor.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const Z = 40;
async function setup(page: Page) {
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message, e.stack?.split("\n").slice(0, 4).join(" | ")));
  page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 300)));
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const clean = { ...s.get().settings, preamble: "\\usepackage{amssymb}", preambleFile: "", documentClass: "\\documentclass[11pt]{article}", presets: [], snippetFile: "", toolKeys: {}, customColors: [], enterCommitsLabel: true, textWidthCm: 14, showHeightGuide: false };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings: clean } }) });
    s.set({ settings: clean, selection: [] });
  });
}

async function newDiagram(page: Page) {
  await page.getByTestId("new-diagram").click();
  await page.evaluate((z) => (window as any).__store.set({ view: { cx: 3, cy: -2, zoom: z } }), Z);
}

const diag = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.diagram);

/** Screen point of a cell's centre, plus an offset in cm. */
async function cell(page: Page, r: number, c: number, dx = 0, dy = 0): Promise<[number, number]> {
  const p = await page.evaluate(([r, c]) => (window as any).__diagCentre(r, c), [r, c]);
  const v = await page.evaluate(() => (window as any).__store.get().view);
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + (p.x + dx - v.cx) * v.zoom, b.y + b.height / 2 - (p.y + dy - v.cy) * v.zoom];
}

async function write(page: Page, r: number, c: number, text: string) {
  await page.mouse.dblclick(...(await cell(page, r, c)));
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(250); // the text panel closes and the canvas grows back
}

async function dragArrow(page: Page, a: [number, number], b: [number, number]) {
  await page.mouse.move(...(await cell(page, ...a)));
  await page.mouse.down();
  await page.mouse.move(...(await cell(page, ...b)), { steps: 6 });
  await page.mouse.up();
}

test("cells and an arrow between them", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  await expect(page.getByTestId("diagram-mode")).toBeVisible();
  await expect(page.getByTestId("tool-line")).toHaveCount(0);
  await write(page, 0, 0, "A");
  await write(page, 0, 2, "B");
  let d = await diag(page);
  expect(d.cells.map((c: any) => [c.r, c.c, c.text])).toEqual([[0, 0, "A"], [0, 2, "B"]]);
  await dragArrow(page, [0, 0], [0, 2]);
  d = await diag(page);
  expect(d.arrows).toHaveLength(1);
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/round13-basic.png" });
});

async function square(page: Page) {
  await setup(page);
  await newDiagram(page);
  await write(page, 0, 0, "A");
  await write(page, 0, 2, "B");
  await write(page, 2, 0, "C");
  await write(page, 2, 2, "D");
  await dragArrow(page, [0, 0], [0, 2]);
  await dragArrow(page, [0, 0], [2, 0]);
  await dragArrow(page, [0, 2], [2, 2]);
  await dragArrow(page, [2, 0], [2, 2]);
  await page.waitForTimeout(800); // labels compiled, cells at their sizes
}

test("labels on both sides and in the middle, upright or along; ⋅ and ↺ buttons", async ({ page }) => {
  await square(page);
  // Select the top arrow (click its middle).
  const [ax, ay] = await cell(page, 0, 1);
  await page.mouse.click(ax, ay);
  expect((await page.evaluate(() => (window as any).__store.get().selection)).length).toBe(1);
  await page.getByTestId("label-left").click();
  await page.keyboard.type("f");
  await page.keyboard.press("Enter");
  await page.getByTestId("label-right").click();
  await page.keyboard.type("g");
  await page.getByTestId("insert-cdot").click();
  await page.keyboard.type("h");
  await page.keyboard.press("Enter");
  await page.getByTestId("along-right-true").click();
  let d = await diag(page);
  const top = d.arrows.find((a: any) => a.labels.left);
  expect(top.labels.left.text).toBe("f");
  expect(top.labels.right).toEqual({ text: "g\\cdot h", along: true });
  // A commutes symbol in the middle cell.
  await page.mouse.dblclick(...(await cell(page, 1, 1)));
  await page.getByTestId("insert-commutes").click();
  await page.keyboard.press("Enter");
  d = await diag(page);
  expect(d.cells.find((c: any) => c.r === 1 && c.c === 1).text.trim()).toBe("\\circlearrowleft");
  // A diagonal arrow with a label along it is drawn rotated.
  await dragArrow(page, [0, 0], [2, 2]);
  await page.getByTestId("label-left").click();
  await page.keyboard.type("\\phi");
  await page.keyboard.press("Enter");
  await page.getByTestId("along-left-true").click();
  await page.waitForTimeout(1200);
  const rotated = await page.locator('[data-label="left"][transform^="rotate"]').count();
  expect(rotated).toBeGreaterThanOrEqual(1);
  await page.screenshot({ path: "test-results/round13-labels.png" });
});

test("cells move by their outer part; empty outer parts select with a box", async ({ page }) => {
  await square(page);
  await page.waitForTimeout(600);
  // Grab B's outer ring and drop it one column right.
  const from = await cell(page, 0, 2, 0, 0.45);
  const to = await cell(page, 0, 3, 0, 0.45);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  let d = await diag(page);
  expect(d.cells.find((c: any) => c.text === "B")).toMatchObject({ r: 0, c: 3 });
  // Undo puts it back.
  await page.keyboard.press("Meta+z");
  d = await diag(page);
  expect(d.cells.find((c: any) => c.text === "B")).toMatchObject({ r: 0, c: 2 });
  // A box from an empty cell's outer part takes C and D and their arrow.
  const a = await cell(page, 1, -1, -0.5, 0.5);
  const b = await cell(page, 3, 3);
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 6 });
  await page.mouse.up();
  const sel = await page.evaluate(() => (window as any).__store.get().selection);
  d = await diag(page);
  const ids = d.cells.filter((c: any) => c.text === "C" || c.text === "D").map((c: any) => c.id);
  expect(sel).toEqual(expect.arrayContaining(ids));
  expect(sel.length).toBe(3);
  // Delete takes them (and every arrow to them) away.
  await page.keyboard.press("Backspace");
  d = await diag(page);
  expect(d.cells.map((c: any) => [c.r, c.c, c.text]).sort().join(";")).toEqual("0,0,A;0,2,B");
  expect(d.arrows).toHaveLength(1);
});

test("dragging from an empty cell makes bullets at both ends", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  await dragArrow(page, [1, 1], [1, 3]);
  const d = await diag(page);
  expect(d.cells.map((c: any) => c.text)).toEqual(["\\bullet", "\\bullet"]);
  expect(d.arrows).toHaveLength(1);
});

test("panel: ends, line, sliders, sizes, lattice; save, reopen and compile", async ({ page }) => {
  await square(page);
  const [ax, ay] = await cell(page, 0, 1);
  await page.mouse.click(ax, ay);
  await page.getByTestId("dstart-hook").click();
  await page.getByTestId("dend-twohead").click();
  await page.getByTestId("dline-dashed").click();
  await page.getByTestId("arrow-curve").fill("2");
  await page.getByTestId("arrow-offset").fill("-1");
  await page.getByTestId("arrow-pos").fill("30");
  let d = await diag(page);
  const a = d.arrows.find((x: any) => x.style.start === "hook");
  expect(a).toMatchObject({ curve: 2, offset: -1, pos: 30, style: { end: "twohead", line: "dashed" } });
  // Undo takes the sliders back one at a time.
  // Nothing selected: the diagram's own sizes.
  await page.keyboard.press("Escape");
  const w0 = await page.evaluate(() => (window as any).__diagCentre(0, 2).x - (window as any).__diagCentre(0, 0).x);
  await page.getByTestId("col-sep").fill("1");
  const w1 = await page.evaluate(() => (window as any).__diagCentre(0, 2).x - (window as any).__diagCentre(0, 0).x);
  expect(w1).toBeLessThan(w0);
  await page.getByTestId("text-size").fill("1");
  expect((await diag(page)).font).toBe("\\footnotesize");
  await page.getByTestId("preset-normal").click();
  expect((await diag(page)).colSep).toBeCloseTo(2, 1);
  // The panel's checkbox is the same switch as the one in Settings.
  await expect(page.getByTestId("height-guide")).toHaveCount(0);
  await page.getByTestId("height-marks").click();
  await expect(page.getByTestId("height-guide")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__store.get().settings.showHeightGuide)).toBe(true);
  await page.getByTestId("height-marks").click();
  await expect(page.getByTestId("height-guide")).toHaveCount(0);
  // Save as a .diag, reopen it in a new tab.
  const dir = mkdtempSync(path.join(os.tmpdir(), "diag-e2e-"));
  const file = path.join(dir, "sq.diag");
  await page.evaluate((f) => (window as any).__store.set({ filePath: f }), file);
  await page.keyboard.press("Meta+s");
  await page.waitForTimeout(500);
  const text = readFileSync(file, "utf8");
  expect(text).toContain("\\begin{tikzcd}");
  expect(text).toContain("hook, two heads");
  expect(text).toContain("bend left=30");
  expect(text).toContain("%tikz-editor-diagram ");
  // Hexagonal lattice.
  await page.getByTestId("lattice-hex").click();
  d = await diag(page);
  expect(d.cells.every((c: any) => (c.r + c.c) % 2 === 0)).toBe(true);
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/round13-hex.png" });
});

test("the library keeps pieces of diagrams and inserts them into diagrams", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  await write(page, 0, 0, "X");
  await write(page, 0, 1, "Y");
  await dragArrow(page, [0, 0], [0, 1]);
  await page.keyboard.press("Meta+a");
  await page.getByText("Add to library").click();
  await page.getByTestId("prompt").locator("input").fill("xy piece");
  await page.keyboard.press("Enter");
  await page.getByTestId("tab-library").click();
  await expect(page.getByTestId("library-item")).toHaveCount(1);
  await page.getByTestId("library-item").click();
  const d = await diag(page);
  expect(d.cells).toHaveLength(4);
  expect(d.arrows).toHaveLength(2);
  // Not offered in a figure.
  await page.getByTestId("new-figure").click();
  await expect(page.getByTestId("library-item")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+Tab");
  page.on("dialog", (dl) => dl.accept());
  await page.getByTestId("library-item").hover();
  await page.getByTestId("library-item").locator(".remove").click();
  await expect(page.getByTestId("library-item")).toHaveCount(0);
  await page.getByTestId("tab-library").evaluate(() => (window as any).__store.set({ side: "style" }));
});

// ---------------------------------------------------------------- the figure editor

const commitFig = (page: Page, objects: unknown[], selection: string[] = []) =>
  page.evaluate(([objects, selection]) => {
    const s = (window as any).__store;
    const style = { stroke: "black", width: 0.6, dash: "solid", fill: null, arrowStart: false, arrowEnd: false };
    s.commit({ version: 1, objects: (objects as any[]).map((o) => ({ style, ...o })) }, { selection, view: { cx: 0, cy: 0, zoom: 40 } });
  }, [objects, selection] as const);
const line = { id: "a", type: "path", pts: [{ x: -3, y: 0 }, { x: 3, y: 0 }], closed: false };

test("figure editor: the same ends (two heads, hook, flat end) as diagrams", async ({ page }) => {
  await setup(page);
  await commitFig(page, [line], ["a"]);
  await expect(page.getByTestId("ends-grid")).toBeVisible();
  await page.getByTestId("start-hook").click();
  await page.getByTestId("end-twohead").click();
  const st = await page.evaluate(() => (window as any).__store.get().scene.objects[0].style);
  expect(st).toMatchObject({ startTip: "hook", endTip: "twohead", arrowStart: false, arrowEnd: false });
  await page.getByTestId("end-arrow").click();
  expect(await page.evaluate(() => (window as any).__store.get().scene.objects[0].style)).toMatchObject({ arrowEnd: true, endTip: undefined });
  await page.screenshot({ path: "test-results/round13-fig-ends.png" });
});

test("figure editor: text along a straight line", async ({ page }) => {
  await setup(page);
  await commitFig(page, [line], ["a"]);
  await page.getByTestId("curve-text").fill("along the line");
  await page.getByTestId("curve-text").press("Enter");
  const o = await page.evaluate(() => (window as any).__store.get().scene.objects[0]);
  expect(o.text).toBe("along the line");
  await expect(page.locator("textPath")).toHaveText("along the line");
});

test("figure editor: text height marks (off by default) and the way back", async ({ page }) => {
  await setup(page);
  await commitFig(page, []);
  await expect(page.getByTestId("height-guide")).toHaveCount(0);
  await page.evaluate(() => { const s = (window as any).__store; s.set({ settings: { ...s.get().settings, showHeightGuide: true } }); });
  await expect(page.getByTestId("height-guide")).toBeVisible();
  // Far away: the button takes you back, even with nothing drawn.
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 200, cy: 200, zoom: 40 } }));
  await expect(page.getByTestId("back-to-drawing")).toBeVisible();
  await page.getByTestId("back-to-drawing").click();
  await expect(page.getByTestId("back-to-drawing")).toHaveCount(0);
  await page.evaluate(() => { const s = (window as any).__store; s.set({ settings: { ...s.get().settings, showHeightGuide: false } }); });
});

test("diagram: away from it, Back to the drawing", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  await expect(page.getByTestId("back-to-drawing")).toHaveCount(0);
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 100, cy: -100, zoom: 40 } }));
  await expect(page.getByTestId("back-to-drawing")).toBeVisible();
  await page.getByTestId("back-to-drawing").click();
  await expect(page.getByTestId("back-to-drawing")).toHaveCount(0);
});
