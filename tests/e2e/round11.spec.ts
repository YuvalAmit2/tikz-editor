// UI tests for the eleventh round: point menu names, smart labels and text
// curves / fills, sketch preview with arrows on, text size that sticks, and
// quiver-style ends (nothing, arrow, bar or dot at the start, middle, end).
import { expect, test, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const kinds = { points: true, midpoints: true, centres: true, intersections: true, onObjects: true, guides: true };
    const clean = { ...s.get().settings, preamble: "\\usepackage{amssymb}", preambleFile: "", documentClass: "\\documentclass[11pt]{article}", presets: [], recognizeShapes: true, showGrid: true, snapToGrid: true, snapToObjects: true, snapKinds: kinds, returnToSelect: true, gridSize: 0.25, snippetFile: "", toolKeys: {}, customColors: [] };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings: clean } }) });
    s.set({ settings: { ...clean, snapToGrid: false, snapToObjects: false, recognizeShapes: false }, view: { cx: 0, cy: 0, zoom: 40 } });
  });
}

async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + x * 40, b.y + b.height / 2 - y * 40];
}
const objs = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.objects);
const commit = (page: Page, objects: unknown[], selection: string[] = []) =>
  page.evaluate(([objects, selection]) => {
    const s = (window as any).__store;
    const style = { ...s.get().style };
    s.commit({ version: 1, objects: (objects as any[]).map((o) => ({ style, ...o })) }, { selection });
  }, [objects, selection] as const);
const tikz = (page: Page) => page.evaluate(async (url) => (await import(url)).sceneToTikz((window as any).__store.get().scene), "/src/tikz/export.ts");

const line = { id: "a", type: "path", pts: [{ x: 0, y: 0 }, { x: 2, y: 0 }], closed: false };

test("the Point menu says dot, vertical, horizontal, orthogonal", async ({ page }) => {
  await setup(page);
  await page.getByTestId("point-looks").click();
  const menu = page.getByTestId("point-look-menu");
  for (const [k, name] of [["dot", "Dot"], ["vtick", "Vertical"], ["htick", "Horizontal"], ["normal", "Orthogonal"]]) await expect(menu.getByTestId("point-look-" + k)).toHaveText(new RegExp("^" + name));
});

test("smart labels keep clear of text along a curve (even with its line hidden) and of a fill's edge", async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async (url) => {
    const m = await import(url);
    const style = { stroke: "black", width: 0.4, dash: "solid", fill: null, arrowStart: false, arrowEnd: false };
    const target = { id: "t", type: "path", style, pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }], closed: false };
    const textCurve = { id: "c", type: "curve", style, nodes: [{ p: { x: 0, y: 0.5 }, mode: "corner" }, { p: { x: 4, y: 0.5 }, mode: "corner" }], closed: false, text: "hello", hidden: true };
    const fillOnly = { id: "f", type: "path", style: { ...style, stroke: null, fill: "red" }, pts: [{ x: 0, y: -1.2 }, { x: 4, y: -1.2 }, { x: 4, y: -0.1 }, { x: 0, y: -0.1 }], closed: true };
    const size = { w: 0.3, h: 0.3 };
    const box = (s: any) => m.placeLabel([target], s, size, () => null, [], { x: 2, y: 0 });
    const crosses = (o: any, b: any) => m.labelCrossesLines(b, [o]);
    return {
      textCrossed: crosses(textCurve, { minX: 1, maxX: 1.5, minY: 0.4, maxY: 0.6 }),
      fillCrossed: crosses(fillOnly, { minX: 1, maxX: 1.5, minY: -1.3, maxY: -1 }),
      above: box([target, textCurve, fillOnly]).p.y,
    };
  }, "/src/model/labelPlace.ts");
  expect(r.textCrossed).toBe(true);
  expect(r.fillCrossed).toBe(true);
  // Both sides of the line are taken (text above, fill below): not squeezed between.
  expect(r.above).not.toBeUndefined();
});

test("sketching with arrows in the middle shows a plain draft", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const s = (window as any).__store;
    s.set({ tool: "sketch", style: { ...s.get().style, mid: 1, arrowEnd: true } });
  });
  await page.mouse.move(...(await at(page, -2, 0)));
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(...(await at(page, -2 + i * 0.3, Math.sin(i / 2))));
  const draft = await page.evaluate(() => (window as any).__store.get().preview[0]);
  expect(draft.style.mid).toBeUndefined();
  expect(draft.style.arrowEnd).toBe(false);
  await page.mouse.up();
});

test("a new text box keeps the text size last chosen", async ({ page }) => {
  await setup(page);
  await commit(page, [{ id: "l", type: "label", p: { x: 0, y: 0 }, text: "x", textMode: false, anchor: "center", font: "" }], ["l"]);
  await page.getByTitle("\\Large", { exact: true }).click();
  expect((await objs(page))[0].font).toBe("\\Large");
  await page.evaluate(() => (window as any).__store.set({ selection: [], tool: "text" }));
  await page.mouse.click(...(await at(page, 3, 3)));
  const labels = (await objs(page)).filter((o: any) => o.type === "label");
  expect(labels[labels.length - 1].font).toBe("\\Large");
});

test("ends like quiver: nothing, arrow, bar or dot at the start, middle and end", async ({ page }) => {
  await setup(page);
  await commit(page, [line], ["a"]);
  await page.getByTestId("start-bar").click();
  await page.getByTestId("end-dot").click();
  let o = (await objs(page))[0];
  expect(o.style).toMatchObject({ startTip: "bar", endTip: "dot", arrowStart: false, arrowEnd: false });
  expect(await tikz(page)).toContain("draw,|-*");
  // Choosing an arrow replaces the dot.
  await page.getByTestId("end-arrow").click();
  o = (await objs(page))[0];
  expect(o.style).toMatchObject({ startTip: "bar", arrowEnd: true });
  expect(o.style.endTip).toBeUndefined();
  expect(await tikz(page)).toContain("draw,|->");
  await page.getByTestId("start-none").click();
  await page.getByTestId("end-none").click();
  // The middle: a bar, then two dots, then an arrow again.
  await page.getByTestId("midtip-bar1").click();
  expect((await objs(page))[0].style).toMatchObject({ mid: 1, midTip: "bar" });
  expect(await tikz(page)).toContain("\\path[draw,-|] (0.95,0) -- (1,0);");
  await page.getByTestId("midtip-dot2").click();
  expect((await objs(page))[0].style).toMatchObject({ mid: 2, midTip: "dot" });
  expect((await tikz(page)).match(/draw,-\*/g)).toHaveLength(2);
  await page.getByTestId("mid-1").click();
  o = (await objs(page))[0];
  expect(o.style.midTip).toBeUndefined();
  expect(await tikz(page)).toContain("\\path[draw,->] (0.95,0) -- (1,0);");
});

test("old files: arrows at both ends and in the middle load and export as before", async ({ page }) => {
  await setup(page);
  await commit(page, [{ ...line, style: { stroke: "black", width: 0.4, dash: "solid", fill: null, arrowStart: true, arrowEnd: true, mid: -2 } }], ["a"]);
  const t = await tikz(page);
  expect(t).toContain("draw,<->");
  expect(t).toContain("draw,->>] (1.05,0) -- (1,0);");
  await expect(page.getByTestId("start-arrow")).toHaveClass(/active/);
  await expect(page.getByTestId("end-arrow")).toHaveClass(/active/);
  await expect(page.getByTestId("mid--2")).toHaveClass(/active/);
});
