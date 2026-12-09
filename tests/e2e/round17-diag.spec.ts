// Round 17 (2026-12-09): diagram mode, clicks, guides, hooks, label-side icons.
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

async function put(page: Page, cells: [number, number, string][], arrows: [number, number][] = []) {
  await page.evaluate(([cells, arrows]) => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    const cs = (cells as any[]).map(([r, c, text], i) => ({ id: "c" + i, r, c, text }));
    const as = (arrows as any[]).map(([a, b], i) => ({ id: "a" + i, from: "c" + a, to: "c" + b, style: { color: "black", width: 0.6, line: "solid", start: "none", end: "arrow" }, labels: {}, pos: 50, offset: 0, curve: 0, shorten: [0, 100] }));
    s.commit({ ...s.get().scene, diagram: { ...d, cells: cs, arrows: as } });
  }, [cells, arrows] as any);
}

const text = (page: Page) => page.evaluate(() => (window as any).__store.get().scene.diagram.cells.map((c: any) => c.text));

test("clicking an arrow opens its label; clicking a cell selects its text, a second click puts the cursor at the end; emptied cells go", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 80);
  await put(page, [[0, 0, "AB"], [0, 2, "C"], [2, 0, "\\bullet"]], [[0, 1], [0, 2]]);
  await settle(page);
  // Arrow: its label editor opens (the left slot).
  await page.mouse.click(...(await cell(page, 0, 1)));
  expect(await page.evaluate(() => (window as any).__store.get().editingLabel)).toBe("lab:a0:left");
  await page.keyboard.press("Escape");
  // Cell: all of its text is selected, so typing replaces it.
  await page.mouse.click(...(await cell(page, 0, 0)));
  await page.keyboard.type("Z");
  expect((await text(page))[0]).toBe("Z");
  // A second click: cursor at the end.
  await page.mouse.click(...(await cell(page, 0, 0)));
  await page.keyboard.type("Y");
  expect((await text(page))[0]).toBe("ZY");
  // Delete everything in a cell with an arrow: it becomes a bullet; one without arrows goes.
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  expect((await text(page))[0]).toBe("\\bullet");
  await page.mouse.click(...(await cell(page, 2, 0)));
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  const d = await diag(page);
  expect(d.cells.some((c: any) => c.text.trim() === "")).toBe(false);
});

test("the inner part of a cell is a square; the text width lines stay put when the first cell is placed; dashes don't slide when zooming", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 60);
  const lines = async () => page.evaluate(() => [...document.querySelectorAll('svg[data-testid="canvas"] > line')].map((l) => Number(l.getAttribute("x1"))));
  const before = await lines();
  await page.mouse.click(...(await cell(page, 0, 3)));
  await page.keyboard.type("A");
  await page.keyboard.press("Enter");
  await settle(page);
  expect(await lines()).toEqual(before);
  // Hover the cell's middle: the ring is as tall as wide.
  await page.keyboard.press("Escape");
  await page.mouse.move(...(await cell(page, 1, 5)));
  await page.mouse.move(...(await cell(page, 0, 3)));
  const ring = (await page.getByTestId("hover-ring").boundingBox())!;
  expect(Math.abs(ring.width - ring.height)).toBeLessThan(1);
  expect(ring.width / 60).toBeGreaterThan(0.55); // cm; was 0.44 for a short text
  // Dashes: the pattern (in drawing units) is the same after a small zoom.
  const dash = () => page.evaluate(() => document.querySelector('[data-testid="diagram-grid"] line')!.getAttribute("stroke-dasharray"));
  const d0 = await dash();
  await page.evaluate(() => { const s = (window as any).__store; s.set({ view: { ...s.get().view, zoom: s.get().view.zoom * 1.03 } }); });
  await settle(page);
  expect(await dash()).toBe(d0);
});

test("hook: clicking it again flips it; new arrows start plain; label-side buttons are icons that follow the arrow", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 60);
  await put(page, [[0, 0, "A"], [0, 2, "B"], [2, 0, "C"]], [[0, 1], [0, 2]]);
  await settle(page);
  await page.evaluate(() => (window as any).__store.set({ selection: ["a0"] }));
  await page.getByTestId("dstart-hook").click();
  let d = await diag(page);
  expect(d.arrows[0].style.start).toBe("hook");
  expect(d.arrows[0].style.hookFlip).toBeUndefined();
  await expect(page.getByTestId("dstart-hook")).toHaveClass(/again/);
  await page.getByTestId("dstart-hook").click();
  d = await diag(page);
  expect(d.arrows[0].style.start).toBe("hook");
  expect(d.arrows[0].style.hookFlip).toBe(true);
  await page.getByTestId("dstart-hook").click();
  expect((await diag(page)).arrows[0].style.hookFlip).toBeUndefined();
  // A new arrow: blank base, one head, whatever was picked last.
  await page.keyboard.press("Escape");
  await dragArrow(page, [0, 1], [1, 0]);
  await page.keyboard.press("Escape");
  d = await diag(page);
  const n = d.arrows[d.arrows.length - 1];
  expect(n.style.start).toBe("none");
  expect(n.style.end).toBe("arrow");
  // Label side icons: a rightward arrow (0), and a downward one (6).
  await page.evaluate(() => (window as any).__store.set({ selection: ["a0"] }));
  await page.getByTestId("label-add").click();
  await page.keyboard.type("f");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("slot-icon-left")).toHaveAttribute("data-dir", "0");
  const up = (await page.getByTestId("slot-icon-left").locator("rect").boundingBox())!;
  const mid = (await page.getByTestId("slot-icon-mid").locator("rect").boundingBox())!;
  expect(up.y).toBeLessThan(mid.y - 3); // left of a rightward arrow is above it
  await page.evaluate(() => (window as any).__store.set({ selection: ["a1"] }));
  await page.getByTestId("label-add").click();
  await page.keyboard.type("g");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("slot-icon-left")).toHaveAttribute("data-dir", "6");
  const rel = async (id: string) => {
    const r = (await page.getByTestId(id).locator("rect").boundingBox())!;
    const v = (await page.getByTestId(id).boundingBox())!;
    return { x: r.x - v.x, y: r.y - v.y };
  };
  expect((await rel("slot-icon-left")).x).toBeGreaterThan((await rel("slot-icon-mid")).x + 3); // left of a downward arrow is to the right of it
});

test("the Text slider changes cells with a size of their own", async ({ page }) => {
  await setup(page);
  await newDiagram(page, 60);
  await put(page, [[0, 0, "A"], [0, 2, "B"]]);
  await page.evaluate(() => { const s = (window as any).__store; const d = s.get().scene.diagram; s.commit({ ...s.get().scene, diagram: { ...d, cells: d.cells.map((c: any, i: number) => (i ? { ...c, font: "\\large" } : c)) } }); });
  await page.getByTestId("text-size").fill("4");
  const d = await diag(page);
  expect(d.font).toBe("\\large");
  expect(d.cells[1].font).toBe("\\Large");
});
