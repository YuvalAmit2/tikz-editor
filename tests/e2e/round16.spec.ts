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

async function buildDiagram(page: Page) {
  await page.getByTestId("new-diagram").click();
  await page.evaluate(() => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    const cell = (id: string, r: number, c: number, text: string) => ({ id, r, c, text });
    const st = (extra = {}) => ({ color: "black", width: 0.6, line: "solid", start: "none", end: "arrow", ...extra });
    const arrow = (id: string, from: string, to: string, extra: any = {}) => ({ id, from, to, style: st(extra.style), labels: extra.labels ?? {}, pos: 50, offset: extra.offset ?? 0, curve: extra.curve ?? 0, shorten: [0, 100] });
    const cells = [
      cell("A", 0, 0, "A"), cell("B", 0, 1, "B"), cell("C", 0, 2, "C"),
      cell("R", 1, 0, "\\mathbb{R}^n"), cell("S", 1, 1, "\\sum_{i=1}^{n}\\frac{x_i}{y_i}"), cell("X", 1, 2, "X"),
      cell("P", 2, 0, "\\bullet"), cell("Q", 2, 1, "Q"), cell("Z", 2, 2, "Z"),
    ];
    const arrows = [
      arrow("a1", "A", "R", { labels: { left: { text: "f" }, mid: { text: "h" }, right: { text: "g" } } }),
      arrow("a2", "R", "S"),
      arrow("a3", "A", "B", { labels: { left: { text: "\\alpha", size: 1, color: "red" } } }),
      arrow("a4", "B", "C", { curve: 2, style: { line: "squiggly" } }),
      arrow("a5", "S", "Z", { style: { line: "dashed", color: "blue" } }),
      arrow("a6", "P", "Q", { offset: 2, labels: { right: { text: "k", pos: 30 } } }),
    ];
    s.commit({ ...s.get().scene, diagram: { ...d, cells, arrows } });
    s.set({ view: { cx: 3.5, cy: -2, zoom: 90 } });
  });
  await page.waitForTimeout(1500);
}
const strip = (d: any) => ({
  cells: d.cells.map((c: any) => ({ r: c.r, c: c.c, text: c.text, color: c.color, font: c.font })).sort((a: any, b: any) => a.r - b.r || a.c - b.c),
  arrows: d.arrows
    .map((a: any) => {
      const at = (id: string) => { const c = d.cells.find((x: any) => x.id === id); return `${c.r},${c.c}`; };
      return { from: at(a.from), to: at(a.to), style: a.style, labels: a.labels, pos: a.pos, offset: a.offset, curve: a.curve, shorten: a.shorten };
    })
    .sort((a: any, b: any) => (a.from + a.to).localeCompare(b.from + b.to)),
});

test("Diagram → Figure → Diagram gives back the same diagram (curved and squiggly arrows, labels on every side, wide cells), without asking", async ({ page }) => {
  await setup(page);
  await buildDiagram(page);
  const before = strip((await store(page)).scene.diagram);
  await page.screenshot({ path: "test-results/round16-roundtrip-0.png" });
  await page.getByTestId("to-figure").click();
  await page.getByRole("button", { name: "Make a figure" }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/round16-roundtrip-1.png" });
  let s = await store(page);
  // The squiggly curved arrow is a wavy curve in the figure.
  expect(s.scene.objects.some((o: any) => o.type === "curve" && o.style.wave === "snake")).toBe(true);
  // Move a cell's text in the figure and edit a label: those changes carry over.
  await page.evaluate(() => {
    const st = (window as any).__store;
    const objs = st.get().scene.objects.map((o: any) => {
      if (o.type === "label" && o.text === "X") return { ...o, text: "Y" };
      if (o.type === "label" && o.diag?.label?.slot === "right" && o.diag.label.arrow === "a1") return { ...o, text: "$\\scriptstyle g'$" };
      return o;
    });
    st.commit({ ...st.get().scene, objects: objs });
  });
  await page.getByTestId("new-diagram").click();
  // Nothing is left out: no question.
  await expect(page.getByRole("button", { name: "Make a diagram" })).toHaveCount(0);
  s = await store(page);
  const after = strip(s.scene.diagram);
  const want = JSON.parse(JSON.stringify(before));
  want.cells.find((c: any) => c.text === "X").text = "Y";
  want.arrows.find((a: any) => a.from === "0,0" && a.to === "1,0").labels.right.text = "g'";
  expect(after).toEqual(want);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/round16-roundtrip-2.png" });
});

test("Figure → Diagram from a hand-drawn figure: text beside a line is its label, curves bend, wide text keeps its arrow; the question says what's left out", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const s = (window as any).__store;
    const st = { stroke: "black", width: 0.6, dash: "solid", fill: null, arrowStart: false, arrowEnd: true };
    const lab = (id: string, x: number, y: number, text: string) => ({ id, type: "label", p: { x, y }, text, textMode: false, anchor: "center", font: "", style: { ...st, arrowEnd: false } });
    s.commit({ version: 1, objects: [
      lab("a", 0, 0, "$A$"), lab("b", 2, 0, "$B$"), lab("w", 2, -1.6, "$\\sum_{i=1}^{n}\\frac{x_i}{y_i}$"),
      { id: "l1", type: "path", style: st, pts: [{ x: 0.3, y: 0 }, { x: 1.7, y: 0 }], closed: false },
      lab("f", 1, 0.25, "$f$"),
      lab("g", 1.05, -0.6, "$\\scriptstyle g$"),
      // A curve from A bending up to B.
      { id: "c1", type: "curve", style: st, closed: false, nodes: [{ p: { x: 0.25, y: 0.2 }, mode: "manual", hin: { x: 0, y: 0 }, hout: { x: 0.5, y: 0.8 } }, { p: { x: 1.75, y: 0.2 }, mode: "manual", hin: { x: -0.5, y: 0.8 }, hout: { x: 0, y: 0 } }] },
      // From A to the wide sum, ending at its box's edge, far from its centre.
      { id: "l2", type: "path", style: st, pts: [{ x: 0.25, y: -0.25 }, { x: 1.3, y: -1.45 }], closed: false },
      // A rectangle: left out.
      { id: "r", type: "path", style: { ...st, arrowEnd: false }, pts: [{ x: 4, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 }, { x: 4, y: 1 }], closed: true },
    ] }, { selection: [] });
  });
  await page.waitForTimeout(2500); // the labels compile (box sizes)
  await page.getByTestId("new-diagram").click();
  const q = page.locator(".choice, [role=dialog]").first();
  await expect(page.getByRole("button", { name: "Make a diagram" })).toBeVisible();
  await expect(page.getByText(/1 shape or line that doesn't join two texts/)).toBeVisible();
  void q;
  await page.screenshot({ path: "test-results/round16-generic-confirm.png" });
  await page.getByRole("button", { name: "Make a diagram" }).click();
  const d = (await store(page)).scene.diagram;
  expect(d.cells.map((c: any) => c.text).sort()).toEqual(["A", "B", "\\sum_{i=1}^{n}\\frac{x_i}{y_i}"]);
  expect(d.arrows).toHaveLength(3);
  const cid = (t: string) => d.cells.find((c: any) => c.text === t).id;
  const straight = d.arrows.find((a: any) => a.from === cid("A") && a.to === cid("B") && a.curve === 0);
  expect(straight.labels.left.text).toBe("f");
  const curved = d.arrows.find((a: any) => a.from === cid("A") && a.to === cid("B") && a.curve !== 0);
  expect(curved.curve).toBeGreaterThan(0);
  const wide = d.arrows.find((a: any) => a.to === cid("\\sum_{i=1}^{n}\\frac{x_i}{y_i}"));
  expect(wide).toBeTruthy();
  expect(wide.labels.left.text).toBe("g");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/round16-generic-diagram.png" });
});

test("diagram: a selected cell under the mouse keeps its solid ring (no dashed one over it)", async ({ page }) => {
  await setup(page);
  await buildDiagram(page);
  const ids = await page.evaluate(() => (window as any).__store.get().scene.diagram.cells.slice(0, 2).map((c: any) => c.id));
  await page.evaluate((ids) => (window as any).__store.set({ selection: ids }), ids);
  const p = await page.evaluate(() => (window as any).__diagCentre(0, 0));
  await page.mouse.move(...(await scr(page, p.x, p.y)));
  await expect(page.getByTestId("hover-cell")).toHaveCount(1);
  await expect(page.getByTestId("cell-selected")).toHaveCount(2);
  await expect(page.getByTestId("hover-cell").locator("rect[stroke-dasharray]")).toHaveCount(0);
  await page.screenshot({ path: "test-results/round16-rings.png" });
  // An unselected cell still shows the dashed ring when hovered.
  const q = await page.evaluate(() => (window as any).__diagCentre(2, 2));
  await page.mouse.move(...(await scr(page, q.x, q.y)));
  await expect(page.getByTestId("hover-cell").locator("rect[stroke-dasharray]")).toHaveCount(1);
});
