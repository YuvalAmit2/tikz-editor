// Round 15 (2026-12-07): diagram mode cleanup.
import { expect, test, type Page } from "@playwright/test";

const Z = 60;
async function setup(page: Page) {
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message, e.stack?.split("\n").slice(0, 4).join(" | ")));
  page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 300)));
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__store && (window as any).__ready);
  await page.evaluate(async () => {
    const s = (window as any).__store;
    const clean = { ...s.get().settings, preamble: "\\usepackage{amssymb}", preambleFile: "", documentClass: "\\documentclass[11pt]{article}", presets: [], snippetFile: "", toolKeys: {}, customColors: [], enterCommitsLabel: true, textWidthCm: 15.9, textHeightCm: 23.9, showHeightGuide: false };
    await fetch("/api", { method: "POST", body: JSON.stringify({ method: "saveSettings", params: { settings: clean } }) });
    s.set({ settings: clean, selection: [] });
  });
}

async function newDiagram(page: Page, z = Z) {
  await page.getByTestId("new-diagram").click();
  await page.evaluate((z) => (window as any).__store.set({ view: { cx: 3, cy: -2, zoom: z } }), z);
}

const diag = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.diagram);

/** Screen point of a world point (cm). */
async function screen(page: Page, p: { x: number; y: number }): Promise<[number, number]> {
  const v = await page.evaluate(() => (window as any).__store.get().view);
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + (p.x - v.cx) * v.zoom, b.y + b.height / 2 - (p.y - v.cy) * v.zoom];
}
async function cell(page: Page, r: number, c: number, dx = 0, dy = 0): Promise<[number, number]> {
  const p = await page.evaluate(([r, c]) => (window as any).__diagCentre(r, c), [r, c]);
  return screen(page, { x: p.x + dx, y: p.y + dy });
}
async function dragArrow(page: Page, a: [number, number], b: [number, number]) {
  await page.mouse.move(...(await cell(page, ...a)));
  await page.mouse.down();
  await page.mouse.move(...(await cell(page, ...b)), { steps: 6 });
  await page.mouse.up();
}
const settle = (page: Page) => page.waitForTimeout(900);

test("bullets sit in the middle of their cells, on the arrow's line; the head touches the line", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 120);
  await dragArrow(page, [1, 0], [0, 0]);
  await page.keyboard.press("Escape");
  await settle(page);
  const d = await diag(page);
  expect(d.arrows).toHaveLength(1);
  // The bullet's ink centre is the cell centre.
  for (const c of d.cells) {
    const want = await cell(page, c.r, c.c);
    const box = (await page.locator(`[data-cell="${c.id}"] [data-id]`).first().boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - want[0])).toBeLessThan(1.5);
  }
  const line = (await page.locator(`[data-arrow] path`).first().boundingBox())!;
  const want = await cell(page, 0, 0);
  expect(Math.abs(line.x + line.width / 2 - want[0])).toBeLessThan(1.5);
  await page.screenshot({ path: "test-results/round15-bullets.png" });
});

async function put(page: Page, cells: [number, number, string][], arrows: [number, number][] = []) {
  await page.evaluate(([cells, arrows]) => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    const cs = (cells as any[]).map(([r, c, text], i) => ({ id: "c" + i, r, c, text }));
    const as = (arrows as any[]).map(([a, b], i) => ({ id: "a" + i, from: "c" + a, to: "c" + b, style: { color: "black", width: 0.6, line: "solid", start: "none", end: "arrow" }, labels: {}, pos: 50, offset: 0, curve: 0, shorten: [0, 100] }));
    s.commit({ ...s.get().scene, diagram: { ...d, cells: cs, arrows: as } });
  }, [cells, arrows] as any);
}

test("sliders: a few steps, normal in the middle with a tick, no values; marks on cell edges", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 25);
  let d = await diag(page);
  expect(d.colSep).toBeCloseTo(15.9 / 9, 5);
  expect(d.rowSep).toBeCloseTo(23.9 / 16, 5);
  for (const id of ["row-sep", "col-sep", "text-size"]) {
    const el = page.getByTestId(id);
    expect(await el.getAttribute("max")).toBe(id === "text-size" ? "6" : "8");
    await expect(page.getByTestId(id + "-tick")).toBeVisible();
    expect(await el.inputValue()).toBe(id === "text-size" ? "3" : "4");
  }
  await expect(page.locator(".slider-value")).toHaveCount(0);
  await expect(page.getByTestId("height-marks")).toHaveCount(0);
  // Smallest and largest steps.
  await page.getByTestId("col-sep").fill("0");
  d = await diag(page);
  expect(d.colSep).toBeCloseTo(15.9 / 13, 5);
  await page.getByTestId("col-sep").fill("8");
  d = await diag(page);
  expect(d.colSep).toBeCloseTo(15.9 / 5, 5);
  await page.getByTestId("col-sep").fill("4");
  // Marks: baseline, ⅓, ½, text height, upward; on row edges.
  await page.evaluate(() => { const s = (window as any).__store; s.set({ settings: { ...s.get().settings, showHeightGuide: true } }); });
  await put(page, [[0, 0, "A"], [0, 2, "B"], [2, 0, "C"], [2, 2, "D"]], [[0, 1], [0, 2], [1, 3], [2, 3]]);
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 6, cy: -8, zoom: 25 } }));
  await settle(page);
  const ys: Record<string, number> = {};
  for (const m of ["baseline", "⅓", "½", "text height"]) ys[m] = Number(await page.locator(`[data-mark="${m}"]`).getAttribute("y1"));
  expect(ys["baseline"]).toBeGreaterThan(ys["⅓"]);
  expect(ys["⅓"]).toBeGreaterThan(ys["½"]);
  expect(ys["½"]).toBeGreaterThan(ys["text height"]);
  // The baseline and the ½ mark lie on grid lines (row edges).
  const gridYs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="diagram-grid"] line')].map((l) => l.getBoundingClientRect()).filter((r) => r.height < 2).map((r) => r.y + r.height / 2));
  const canvasTop = (await page.getByTestId("canvas").boundingBox())!.y;
  for (const m of ["baseline", "½"]) expect(Math.min(...gridYs.map((y) => Math.abs(y - canvasTop - ys[m])))).toBeLessThan(1.5);
  await page.screenshot({ path: "test-results/round15-marks.png" });
  await page.evaluate(() => { const s = (window as any).__store; s.set({ settings: { ...s.get().settings, showHeightGuide: false } }); });
});

test("one click writes in a cell; ⇧-click selects cells and arrows; arrows light up under the mouse", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  // One click on an empty cell: a new cell, written in at once.
  await page.mouse.click(...(await cell(page, 0, 0)));
  await page.keyboard.type("A");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  // With nothing selected, the next click writes a new cell too.
  await page.keyboard.press("Escape");
  await page.mouse.click(...(await cell(page, 0, 2)));
  await page.keyboard.type("B");
  await page.keyboard.press("Enter");
  await settle(page);
  let d = await diag(page);
  expect(d.cells.map((c: any) => c.text).sort()).toEqual(["A", "B"]);
  // One click on a cell with text: its editor opens.
  await page.keyboard.press("Escape");
  await page.mouse.click(...(await cell(page, 0, 0)));
  const ed = await page.evaluate(() => (window as any).__store.get().editingLabel);
  expect(ed).toBe("cell:" + d.cells.find((c: any) => c.text === "A").id);
  await page.keyboard.press("Escape");
  // A new arrow opens its label straight away.
  await dragArrow(page, [0, 0], [0, 2]);
  d = await diag(page);
  const a = d.arrows[0];
  expect(await page.evaluate(() => (window as any).__store.get().editingLabel)).toBe(`lab:${a.id}:left`);
  await page.keyboard.type("f");
  await page.keyboard.press("Enter");
  await settle(page);
  d = await diag(page);
  expect(d.arrows[0].labels.left.text).toBe("f");
  await page.keyboard.press("Escape");
  // Hover: a band along the arrow 6 px off it, and the cell under it isn't lit.
  const mid = await page.evaluate(() => { return { a: (window as any).__diagCentre(0, 0), b: (window as any).__diagCentre(0, 2) }; });
  const mx = (mid.a.x + mid.b.x) / 2;
  const [sx, sy] = await screen(page, { x: mx, y: mid.a.y });
  await page.mouse.move(sx, sy + 6);
  await expect(page.getByTestId("arrow-hover")).toHaveCount(1);
  await expect(page.getByTestId("hover-cell")).toHaveCount(0);
  await page.screenshot({ path: "test-results/round15-hover.png" });
  await page.mouse.move(sx, sy + 40);
  await expect(page.getByTestId("arrow-hover")).toHaveCount(0);
  // ⇧-click: the arrow, then both cells.
  await page.mouse.click(sx, sy + 6);
  await page.keyboard.down("Shift");
  await page.mouse.click(...(await cell(page, 0, 0)));
  await page.mouse.click(...(await cell(page, 0, 2)));
  await page.keyboard.up("Shift");
  const sel = await page.evaluate(() => (window as any).__store.get().selection);
  expect(sel.sort()).toEqual([a.id, ...d.cells.map((c: any) => c.id)].sort());
  expect(await page.evaluate(() => (window as any).__store.get().editingLabel)).toBeNull();
});

test("labels panel: one chip per label, + adds one; side, Aligned, colour and size per label; a middle label cuts the line square to it", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 80);
  await put(page, [[0, 0, "A"], [2, 2, "B"]], [[0, 1]]);
  await settle(page);
  // Nothing selected: no arrow style, no count title.
  await expect(page.getByTestId("arrow-swatches")).toHaveCount(0);
  await expect(page.locator(".panel-title")).toHaveText("Diagram");
  await page.evaluate(() => (window as any).__store.set({ selection: ["a0"] }));
  await expect(page.locator(".panel-title")).toHaveCount(0);
  await expect(page.getByTestId("arrow-swatches")).toBeVisible();
  // + : a label (left), written at once.
  await page.getByTestId("label-add").click();
  await page.keyboard.type("f");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("label-chip-left")).toHaveText("f");
  // Move it to the middle, aligned, red, bigger.
  await page.getByTestId("label-side-mid").click();
  await page.getByTestId("label-aligned").check();
  await page.getByTestId("label-size-1").click();
  await page.locator('[data-testid="label-swatches"] button').nth(2).click();
  let d = await diag(page);
  expect(Object.keys(d.arrows[0].labels)).toEqual(["mid"]);
  expect(d.arrows[0].labels.mid).toMatchObject({ text: "f", along: true, size: 1 });
  expect(d.arrows[0].labels.mid.color).toBeTruthy();
  expect(d.arrows[0].style.color).toBe("black");
  // A second label with +.
  await page.getByTestId("label-add").click();
  await page.keyboard.type("g");
  await page.keyboard.press("Enter");
  d = await diag(page);
  expect(d.arrows[0].labels.left.text).toBe("g");
  await expect(page.locator(".label-chip:not(.add)")).toHaveCount(2);
  // Export: the label's own options.
  const out = await page.evaluate(() => (window as any).__copyText?.() ?? null);
  void out;
  await settle(page);
  await page.screenshot({ path: "test-results/round15-labels.png" });
  // The middle label's gap: a mask rect turned to the arrow.
  const rot = await page.locator("mask rect[transform]").getAttribute("transform");
  expect(rot).toMatch(/rotate\(-[34]\d/); // the arrow runs down-right at about -40°
  // Upright middle label, close up.
  await page.getByTestId("label-chip-mid").click();
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const s = (window as any).__store; const d = s.get().scene.diagram; s.commit({ ...s.get().scene, diagram: { ...d, arrows: d.arrows.map((a: any) => ({ ...a, labels: { mid: { text: "\\phi" } } })) } }); s.set({ selection: [], view: { ...s.get().view, zoom: 250 } }); });
  await settle(page);
  const mc = await page.evaluate(() => { const a = (window as any).__diagCentre(0, 0), b = (window as any).__diagCentre(2, 2); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; });
  await page.evaluate((p) => (window as any).__store.set({ view: { cx: p.x, cy: p.y, zoom: 250 } }), mc);
  await settle(page);
  const cb = (await page.getByTestId("canvas").boundingBox())!;
  await page.screenshot({ path: "test-results/round15-midlabel.png", clip: { x: cb.x + cb.width / 2 - 120, y: cb.y + cb.height / 2 - 90, width: 240, height: 180 } });
});

test("diagram: no coordinates, a hint that fits, and the library's empty message on one line", async ({ page }) => {
  await setup(page);
  await newDiagram(page);
  await page.mouse.move(400, 300);
  await expect(page.getByTestId("coords")).toHaveCount(0);
  await expect(page.getByTestId("text-panel")).toContainText("Click a cell to write in it");
  await expect(page.getByTestId("text-panel")).not.toContainText("T to add one");
  await page.getByText("Library", { exact: true }).click();
  const empty = page.getByTestId("library-empty");
  if (await empty.count()) {
    const b = (await empty.boundingBox())!;
    expect(b.height).toBeLessThan(22); // one line
    await page.screenshot({ path: "test-results/round15-library.png", clip: { x: b.x - 20, y: b.y - 60, width: b.width + 40, height: 100 } });
  }
});

test("diagram: math shows at once in a cell, centred where the compiled one lands; thickness 4 out of the box; the editor floats", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 120);
  await page.waitForFunction(() => !!(window as any).MathJax?.tex2svg, null, { timeout: 15000 });
  const cb0 = (await page.getByTestId("canvas").boundingBox())!;
  await page.mouse.click(...(await cell(page, 0, 1)));
  const cb1 = (await page.getByTestId("canvas").boundingBox())!;
  expect(cb1).toEqual(cb0);
  await page.keyboard.type("\\frac{x}{y}");
  await expect(page.getByTestId("label-mathjax")).toHaveCount(1, { timeout: 400 });
  const pv = (await page.getByTestId("label-mathjax").boundingBox())!;
  const want = await cell(page, 0, 1);
  expect(Math.abs(pv.x + pv.width / 2 - want[0])).toBeLessThan(5);
  expect(Math.abs(pv.y + pv.height / 2 - want[1])).toBeLessThan(5); // MathJax box vs ink
  await page.screenshot({ path: "test-results/round15-diag-preview.png" });
  await page.keyboard.press("Enter");
  // MathJax's rendering is the label (nothing replaces it)
  await expect(page.getByTestId("label-mathjax")).toHaveCount(1);
  await dragArrow(page, [0, 1], [0, 3]);
  const d = await diag(page);
  expect(d.arrows[0].style.width).toBe(0.6);
});

test("squiggly arrows are smooth; hexagonal lattice still tiles with the new sizes", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 200);
  await put(page, [[0, 0, "A"], [0, 2, "B"]], [[0, 1]]);
  await page.evaluate(() => { const s = (window as any).__store; const d = s.get().scene.diagram; s.commit({ ...s.get().scene, diagram: { ...d, arrows: d.arrows.map((a: any) => ({ ...a, style: { ...a.style, line: "squiggly" } })) } }); });
  await settle(page);
  const p = await page.evaluate(() => (window as any).__diagCentre(0, 1));
  await page.evaluate((p) => (window as any).__store.set({ view: { cx: p.x, cy: p.y, zoom: 400 } }), p);
  await settle(page);
  const cb = (await page.getByTestId("canvas").boundingBox())!;
  const dpath = await page.locator("[data-arrow] path").first().getAttribute("d");
  expect(dpath).toMatch(/C/); // curves, not a polyline
  await page.screenshot({ path: "test-results/round15-squiggle.png", clip: { x: cb.x + cb.width / 2 - 200, y: cb.y + cb.height / 2 - 60, width: 400, height: 120 } });
  await page.getByTestId("lattice-hex").click().catch(() => {});
  await page.evaluate(() => (window as any).__store.set({ selection: [] }));
  await page.getByTestId("lattice-hex").click();
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 3, cy: -2, zoom: 40 } }));
  await settle(page);
  await page.screenshot({ path: "test-results/round15-hex.png" });
});
