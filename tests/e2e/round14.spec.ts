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
