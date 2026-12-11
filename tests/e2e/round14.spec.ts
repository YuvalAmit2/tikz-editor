// Round 14 (2026-12-07), figure-editor items: hexagonal tiling, fills that
// follow their objects, the mode switch, arrow thickness, hover highlight and
// picking, the floating text editor, instant math.
import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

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
const store = (page: Page) => page.evaluate(() => (window as any).__store.get());
/** Screen point of a scene point (cm). */
async function scr(page: Page, x: number, y: number): Promise<[number, number]> {
  const v = await page.evaluate(() => (window as any).__store.get().view);
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + (x - v.cx) * v.zoom, b.y + b.height / 2 - (y - v.cy) * v.zoom];
}

test("hexagonal lattice: hexagons tile the canvas, and the hovered cell is a hexagon", async ({ page }) => {
  await setup(page);
  await page.getByTestId("new-diagram").click();
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 0, cy: 0, zoom: 40 } }));
  await page.getByTestId("lattice-hex").click();
  const grid = page.getByTestId("diagram-grid");
  await expect(grid.locator("path")).toHaveCount(1);
  const d = await grid.locator("path").getAttribute("d");
  expect((d!.match(/M/g) ?? []).length).toBeGreaterThan(30);
  // Hover near the top corner of cell (0,0): that cell, not the row above.
  const top = await page.evaluate(() => (window as any).__diagHex?.(0, 0));
  const ctr = await page.evaluate(() => (window as any).__diagCentre(0, 0));
  await page.mouse.move(...(await scr(page, ctr.x + 0.9 * (top.x - ctr.x), ctr.y + 0.9 * (top.y - ctr.y))));
  await expect(page.getByTestId("hover-cell").locator("polygon")).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).__store.get().diagHover)).toMatchObject({ r: 0, c: 0 });
  await page.screenshot({ path: "test-results/round14-hex.png" });
});

const S3 = Math.sqrt(3);
async function threeCircles(page: Page) {
  await page.evaluate((s3) => {
    const s = (window as any).__store;
    const st = { stroke: "black", width: 0.4, dash: "solid", fill: null, arrowStart: false, arrowEnd: false };
    const c = (id: string, x: number, y: number) => ({ id, type: "ellipse", style: st, c: { x, y }, rx: 1, ry: 1, rot: 0 });
    s.commit({ version: 1, objects: [c("a", 0, 1.9 / s3), c("b", -0.95, -1.9 / (2 * s3)), c("c", 0.95, -1.9 / (2 * s3)), c("d", 3.2, 0)] }, { selection: [] });
    s.set({ view: { cx: 0, cy: 0, zoom: 120 } });
  }, S3);
}

test("fill: a region between circles follows them; filling again recolours in front", async ({ page }) => {
  await setup(page);
  await threeCircles(page);
  await page.evaluate(() => (window as any).__store.set({ tool: "fill", style: { ...(window as any).__store.get().style, fill: "red!40" } }));
  await page.mouse.click(...(await scr(page, 0, 0)));
  let s = await store(page);
  expect(s.scene.objects).toHaveLength(5);
  const f = s.scene.objects.find((o: any) => o.fillOf);
  expect(f.style.fill).toBe("red!40");
  expect(s.scene.objects.indexOf(f)).toBe(0);
  await page.screenshot({ path: "test-results/round14-fill-1.png" });

  // Drag circle a down a little (by its outline): the fill follows.
  await page.evaluate(() => (window as any).__store.set({ tool: "select", selection: [] }));
  const top = 1.9 / S3 + 1;
  await page.mouse.move(...(await scr(page, 0, top)));
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(...(await scr(page, 0, top - 0.02 * k)));
  await page.mouse.up();
  s = await store(page);
  const a = s.scene.objects.find((o: any) => o.id === "a");
  expect(a.c.y).toBeLessThan(1.9 / S3 - 0.05);
  const f2 = s.scene.objects.find((o: any) => o.id === f.id);
  const ys = (o: any) => (o.pts ?? o.nodes.map((n: any) => n.p)).map((p: any) => p.y);
  expect(Math.max(...ys(f2))).toBeLessThan(Math.max(...ys(f)) - 0.05);
  await page.screenshot({ path: "test-results/round14-fill-2.png" });

  // Fill it again in another colour: the same fill changes colour (no new shape).
  await page.evaluate(() => (window as any).__store.set({ tool: "fill", style: { ...(window as any).__store.get().style, fill: "blue!40" } }));
  await page.mouse.click(...(await scr(page, 0, 0)));
  s = await store(page);
  expect(s.scene.objects).toHaveLength(5);
  expect(s.scene.objects.find((o: any) => o.id === f.id).style.fill).toBe("blue!40");
  // Inside a circle on its own: that circle's own fill (no new shape).
  await page.evaluate(() => (window as any).__store.set({ tool: "fill" }));
  await page.mouse.click(...(await scr(page, 3.2, 0)));
  s = await store(page);
  expect(s.scene.objects).toHaveLength(5);
  expect(s.scene.objects.find((o: any) => o.id === "d").style.fill).toBe("blue!40");
  // Undo/redo keep it consistent.
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  s = await store(page);
  expect(s.scene.objects.find((o: any) => o.id === f.id).style.fill).toBe("red!40");
  await page.screenshot({ path: "test-results/round14-fill-3.png" });
});

test("Diagram / Figure switches this document in place (same tab, same file), both ways", async ({ page }) => {
  await setup(page);
  const dir = mkdtempSync(path.join(os.tmpdir(), "mode-e2e-"));
  const file = path.join(dir, "fig.tikz");
  await page.evaluate((f) => (window as any).__store.set({ filePath: f }), file);
  // Empty figure → diagram: no question, same tab and file.
  await page.getByTestId("new-diagram").click();
  let s = await store(page);
  expect(s.scene.diagram).toBeTruthy();
  expect(s.tabs).toHaveLength(1);
  expect(s.filePath).toBe(file);
  // A cell, saved into the .tikz file.
  await page.mouse.dblclick(...(await (async () => { const p = await page.evaluate(() => (window as any).__diagCentre(0, 0)); return scr(page, p.x, p.y); })()));
  await page.keyboard.type("A");
  await page.keyboard.press("Escape");
  await page.mouse.dblclick(...(await (async () => { const p = await page.evaluate(() => (window as any).__diagCentre(0, 1)); return scr(page, p.x, p.y); })()));
  await page.keyboard.type("B");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    const [a, b] = d.cells;
    s.commit({ ...s.get().scene, diagram: { ...d, arrows: [{ id: "x", from: a.id, to: b.id, style: { color: "black", width: 0.4, line: "solid", start: "none", end: "arrow" }, labels: { left: { text: "f" } }, pos: 50, offset: 0, curve: 0, shorten: [0, 100] }] } });
  });
  await page.keyboard.press("Meta+s");
  await page.waitForTimeout(500);
  expect(readFileSync(file, "utf8")).toContain("%tikz-editor-diagram ");
  await page.screenshot({ path: "test-results/round14-mode-diagram.png" });
  // Diagram → figure: asks (not empty), then text and a line with an arrowhead.
  await page.getByTestId("to-figure").click();
  await page.getByRole("button", { name: "Make a figure" }).click();
  s = await store(page);
  expect(s.scene.diagram).toBeFalsy();
  expect(s.tabs).toHaveLength(1);
  const types = s.scene.objects.map((o: any) => o.type).sort();
  expect(types).toEqual(["label", "label", "label", "path"]);
  expect(s.scene.objects.find((o: any) => o.type === "path").style.arrowEnd).toBe(true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/round14-mode-figure.png" });
  // ⌘Z: the diagram again.
  await page.keyboard.press("Meta+z");
  expect((await store(page)).scene.diagram.cells).toHaveLength(2);
  await page.keyboard.press("Meta+Shift+z");
  // Figure → diagram again: everything comes back, its label too (round 16: nothing is left out, so no question).
  await page.getByTestId("new-diagram").click();
  s = await store(page);
  expect(s.scene.diagram.cells.map((c: any) => c.text).sort()).toEqual(["A", "B"]);
  expect(s.scene.diagram.arrows).toHaveLength(1);
  expect(s.scene.diagram.arrows[0].labels.left.text).toBe("f");
  // Reopening the .tikz file that holds a diagram opens a diagram.
  writeFileSync(path.join(dir, "copy.tikz"), readFileSync(file, "utf8"));
  await page.evaluate(() => (window as any).__store.set({ dirty: false }));
  await page.evaluate((f) => (window as any).__openPath(f), path.join(dir, "copy.tikz"));
  s = await store(page);
  expect(s.scene.diagram.cells).toHaveLength(2);
});

test("lines light up under the mouse; a line under its label can be picked", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const s = (window as any).__store;
    const st = { stroke: "black", width: 0.6, dash: "solid", fill: null, arrowStart: false, arrowEnd: true };
    s.commit({ version: 1, objects: [
      { id: "l", type: "path", style: st, pts: [{ x: 0, y: 0 }, { x: 3, y: 0 }], closed: false },
      { id: "c", type: "curve", style: { ...st, arrowEnd: false }, nodes: [{ p: { x: 0, y: -2 }, mode: "smooth" }, { p: { x: 1.5, y: -1 }, mode: "smooth" }, { p: { x: 3, y: -2 }, mode: "smooth" }], closed: false },
      { id: "t", type: "label", style: st, p: { x: 1.5, y: 0.05 }, text: "f", textMode: false, anchor: "center", font: "" },
    ] }, { selection: [] });
    s.set({ view: { cx: 1.5, cy: -1, zoom: 80 }, tool: "select" });
  });
  await page.waitForTimeout(1500); // the label compiles
  // 7 px off the curve: highlighted, and a click picks it.
  const [cx, cy] = await scr(page, 1.5, -1);
  await page.mouse.move(cx, cy - 7);
  await expect(page.getByTestId("hover-band")).toHaveCount(1);
  expect((await store(page)).hoverObj).toBe("c");
  await page.screenshot({ path: "test-results/round14-hover-curve.png", clip: { x: cx - 200, y: cy - 150, width: 400, height: 260 } });
  await page.mouse.click(cx, cy - 7);
  expect((await store(page)).selection).toEqual(["c"]);
  // Away from everything: no band.
  await page.mouse.move(cx + 300, cy + 200);
  await expect(page.getByTestId("hover-band")).toHaveCount(0);
  // The arrow right under its label "f": the arrow (the label is picked on its text away from the line).
  const [lx, ly] = await scr(page, 1.5, 0);
  await page.mouse.move(lx + 1, ly);
  expect((await store(page)).hoverObj).toBe("l");
  await page.screenshot({ path: "test-results/round14-hover-arrow.png", clip: { x: lx - 200, y: ly - 100, width: 400, height: 200 } });
  const box = await page.evaluate(() => (window as any).__labelBox((window as any).__store.get().scene.objects[2]));
  if (box) {
    await page.mouse.move(...(await scr(page, 1.5, box.maxY - 0.01)));
    expect((await store(page)).hoverObj).toBe("t");
  }
});

test("the text editor floats over the canvas: opening it doesn't move or shrink anything", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 0, cy: 0, zoom: 80 } }));
  const before = (await page.getByTestId("canvas").boundingBox())!;
  const v0 = (await store(page)).view;
  await page.keyboard.press("t");
  await page.mouse.click(before.x + 300, before.y + 200);
  await expect(page.getByTestId("text-panel")).toHaveClass(/active/);
  await page.keyboard.type("x^2");
  await page.waitForTimeout(300);
  const after = (await page.getByTestId("canvas").boundingBox())!;
  expect(after).toEqual(before);
  expect((await store(page)).view).toEqual(v0);
  // Over the canvas only: the side panel's bottom is not covered.
  const tp = (await page.getByTestId("text-panel").boundingBox())!;
  expect(tp.x + tp.width).toBeLessThanOrEqual(before.x + before.width + 1);
  expect(tp.y).toBeLessThan(before.y + before.height);
  await page.screenshot({ path: "test-results/round14-textpanel.png" });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("text-panel")).not.toHaveClass(/active/);
  // Diagram mode shares it.
  await page.evaluate(() => (window as any).__store.commit({ version: 1, objects: [] }));
  await page.getByTestId("new-diagram").click();
  const db = (await page.getByTestId("canvas").boundingBox())!;
  const p = await page.evaluate(() => (window as any).__diagCentre(0, 0));
  await page.mouse.dblclick(...(await scr(page, p.x, p.y)));
  await expect(page.getByTestId("text-panel")).toHaveClass(/active/);
  expect((await page.getByTestId("canvas").boundingBox())!).toEqual(db);
});

test("math shows at once while typing (MathJax), and MathJax's rendering is the label (2026-12-11)", async ({ page }) => {
  await setup(page);
  // A macro from the preamble: MathJax knows it too.
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const settings = { ...s.get().settings, preamble: "\\usepackage{amssymb}\\newcommand{\\R}{\\mathbb{R}}" };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings } }) });
    s.set({ settings, view: { cx: 0, cy: 0, zoom: 120 } });
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 0, cy: 0, zoom: 120 } }));
  await page.waitForFunction(() => !!(window as any).MathJax?.tex2svg, null, { timeout: 15000 });
  const c = (await page.getByTestId("canvas").boundingBox())!;
  await page.keyboard.press("t");
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await page.keyboard.type("\\frac{a}{b}+\\R");
  // Right away (well before pdflatex could answer): a MathJax rendering, not the raw text.
  await expect(page.getByTestId("label-mathjax")).toHaveCount(1, { timeout: 300 });
  const pv = (await page.getByTestId("label-mathjax").boundingBox())!;
  await page.screenshot({ path: "test-results/round14-instant-preview.png", clip: { x: pv.x - 60, y: pv.y - 40, width: pv.width + 120, height: pv.height + 80 } });
  // The label's own box (its ink, as outlined; not the group with the
  // selection handles), while it's a preview and once compiled.
  const inkBox = () => page.evaluate(() => {
    const s = (window as any).__store.get();
    return (window as any).__labelBox(s.scene.objects.find((o: any) => o.id === s.selection[0]));
  });
  const before = await inkBox();
  // Since 2026-12-11 nothing replaces it (labels are compiled only when
  // MathJax can't typeset them): later it's the same label, same place and size.
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("label-mathjax")).toHaveCount(1);
  const after = await inkBox();
  const w0 = before.maxX - before.minX, w1 = after.maxX - after.minX;
  const h0 = before.maxY - before.minY, h1 = after.maxY - after.minY;
  expect(Math.abs(w0 - w1) / w1).toBeLessThan(0.08);
  expect(Math.abs(h0 - h1) / h1).toBeLessThan(0.08);
  expect(Math.abs((before.minX + before.maxX) / 2 - (after.minX + after.maxX) / 2)).toBeLessThan(0.04);
  expect(Math.abs((before.minY + before.maxY) / 2 - (after.minY + after.maxY) / 2)).toBeLessThan(0.04);
  await page.screenshot({ path: "test-results/round14-later.png", clip: { x: pv.x - 60, y: pv.y - 40, width: pv.width + 120, height: pv.height + 80 } });
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const settings = { ...s.get().settings, preamble: "\\usepackage{amssymb}" };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings } }) });
  });
});
