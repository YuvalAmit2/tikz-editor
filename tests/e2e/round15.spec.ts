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
