// Round 16 (2026-12-07): fixes for the bug hunt (narrow toolbar, linked fills,
// diagram ⇄ figure round trip, math preview size, label spacing).
import { expect, test, type Page } from "@playwright/test";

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

/** Every right-hand toolbar button is inside the window and on the toolbar's row. */
async function rightButtonsVisible(page: Page, width: number) {
  for (const name of ["New", /^(Diagram|Figure)$/, "Open", "Save", "Copy"]) {
    const b = (await page.locator(".toolbar .files button", { hasText: name }).first().boundingBox())!;
    expect(b, String(name)).toBeTruthy();
    expect(b.x + b.width, String(name)).toBeLessThanOrEqual(width);
    expect(b.y).toBeLessThan(80);
  }
  const s = (await page.getByTestId("open-settings").boundingBox())!;
  expect(s.x + s.width).toBeLessThanOrEqual(width);
}

test("narrow windows: the right-hand buttons stay, tools that don't fit go into »; the side panel is inside the window", async ({ page }) => {
  await setup(page);
  for (const width of [1280, 1000, 750, 700, 600]) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(150);
    await rightButtonsVisible(page, width);
    if (width === 1280 || width === 750) await page.screenshot({ path: `test-results/round16-toolbar-${width}.png`, clip: { x: 0, y: 0, width, height: 90 } });
    const more = page.getByTestId("toolbar-more");
    if (width >= 1280) await expect(more).toHaveCount(0);
    else await expect(more).toHaveCount(1);
    // No visible toolbar button overlaps another or sits past the » button.
    const vis = await page.evaluate(() =>
      [...document.querySelectorAll(".toolbar .tb-fit > [data-ov]")].filter((e) => getComputedStyle(e).visibility !== "hidden").map((e) => (e as HTMLElement).getBoundingClientRect()).map((r) => ({ x: r.x, r: r.right, y: r.y })),
    );
    for (const v of vis) expect(v.y).toBeLessThan(50);
    if (width < 1280) {
      const m = (await more.boundingBox())!;
      for (const v of vis) expect(v.r).toBeLessThanOrEqual(m.x + 1);
    }
    // Canvas and side panel share the width; the panel is fully inside.
    const panel = (await page.locator("aside.panel").boundingBox())!;
    const canvas = (await page.getByTestId("canvas").boundingBox())!;
    expect(panel.x + panel.width).toBeLessThanOrEqual(width + 0.5);
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(panel.x + 0.5);
  }
  // At 600 px: the hidden tools are in the » menu and work from there.
  await page.screenshot({ path: "test-results/round16-toolbar-600.png" });
  await page.getByTestId("toolbar-more").click();
  await expect(page.getByTestId("toolbar-more-menu")).toBeVisible();
  await expect(page.getByTestId("more-tool-trim")).toBeVisible();
  await expect(page.getByTestId("more-undo")).toBeVisible();
  await page.screenshot({ path: "test-results/round16-toolbar-more.png" });
  await page.getByTestId("more-tool-trim").click();
  expect(await page.evaluate(() => (window as any).__store.get().tool)).toBe("trim");
  await expect(page.getByTestId("toolbar-more-menu")).toHaveCount(0);
  // The Diagram button is reachable and works at 600 px; diagram mode fits too.
  await page.getByTestId("new-diagram").click();
  await rightButtonsVisible(page, 600);
  await page.screenshot({ path: "test-results/round16-toolbar-600-diagram.png" });
  await page.setViewportSize({ width: 1280, height: 820 });
});
