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

const store = (page: Page) => page.evaluate(() => (window as any).__store.get());
async function scr(page: Page, x: number, y: number): Promise<[number, number]> {
  const v = await page.evaluate(() => (window as any).__store.get().view);
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + (x - v.cx) * v.zoom, b.y + b.height / 2 - (y - v.cy) * v.zoom];
}

test("fills: dragging a circle away drops the fills whose region is gone (others stay put); deleting a circle takes its fills; ⌘Z brings them back", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const s = (window as any).__store;
    const st = { stroke: "black", width: 0.4, dash: "solid", fill: null, arrowStart: false, arrowEnd: false };
    const c = (id: string, x: number, y: number) => ({ id, type: "ellipse", style: st, c: { x, y }, rx: 1.2, ry: 1.2, rot: 0 });
    s.commit({ version: 1, objects: [c("a", 0, 0.7), c("b", -0.6, -0.35), c("c", 0.6, -0.35)] }, { selection: [] });
    s.set({ view: { cx: 1, cy: 0, zoom: 90 } });
  });
  // Lens a∩b (not c), a only, a∩b∩c, c only.
  const spots: [string, number, number][] = [["red!50", -0.75, 0.45], ["green!50", 0.2, 1.6], ["yellow!60", 0, 0], ["orange!60", 1.3, -0.9]];
  for (const [fill, x, y] of spots) {
    await page.evaluate((fill) => (window as any).__store.set({ tool: "fill", style: { ...(window as any).__store.get().style, fill } }), fill);
    await page.mouse.click(...(await scr(page, x, y)));
  }
  let s = await store(page);
  expect(s.scene.objects.filter((o: any) => o.fillOf)).toHaveLength(4);
  await page.screenshot({ path: "test-results/round16-fills-1.png" });
  // Drag circle b far right by its outline.
  await page.evaluate(() => (window as any).__store.set({ tool: "select", selection: [] }));
  await page.mouse.move(...(await scr(page, -1.8, -0.35)));
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(...(await scr(page, -1.8 + 0.5 * k, -0.35)));
  await page.mouse.up();
  s = await store(page);
  expect(s.scene.objects.find((o: any) => o.id === "b").c.x).toBeGreaterThan(4);
  const fills = s.scene.objects.filter((o: any) => o.fillOf);
  expect(fills.map((o: any) => o.style.fill).sort()).toEqual(["green!50", "orange!60"]);
  await page.screenshot({ path: "test-results/round16-fills-2.png" });
  await page.keyboard.press("Meta+z");
  s = await store(page);
  expect(s.scene.objects.filter((o: any) => o.fillOf)).toHaveLength(4);
  // Delete circle a: the fills it bounds go with it; one ⌘Z brings all back.
  await page.evaluate(() => (window as any).__store.set({ selection: ["a"] }));
  await page.keyboard.press("Backspace");
  s = await store(page);
  expect(s.scene.objects.find((o: any) => o.id === "a")).toBeUndefined();
  expect(s.scene.objects.filter((o: any) => o.fillOf && o.fillOf.ids.includes("a"))).toHaveLength(0);
  await page.screenshot({ path: "test-results/round16-fills-3.png" });
  await page.keyboard.press("Meta+z");
  s = await store(page);
  expect(s.scene.objects.filter((o: any) => o.fillOf)).toHaveLength(4);
  expect(s.scene.objects.find((o: any) => o.id === "a")).toBeTruthy();
});
