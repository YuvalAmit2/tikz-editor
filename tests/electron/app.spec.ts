import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "../..");
const electronBin = path.join(root, "node_modules/.bin/electron");

// The PATH an app gets when opened from the Dock or from yalatex-editor: no
// TeX on it. The app must find pdflatex anyway ("labels compile in the app").
const DOCK_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

let app: ElectronApplication;
let page: Page;
let home: string;
let work: string;

test.beforeAll(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), "tikz-app-home-"));
  work = mkdtempSync(path.join(os.tmpdir(), "tikz-app-work-"));
  // TIKZ_APP="release/mac-arm64/TikZ Editor.app/Contents/MacOS/TikZ Editor": test the packaged app.
  const fig = path.join(work, "graphics/first.tikz");
  const how = process.env.TIKZ_APP ? { executablePath: path.resolve(process.env.TIKZ_APP), args: [fig] } : { args: [root, fig] };
  app = await electron.launch({ ...how, env: { ...process.env, PATH: DOCK_PATH, TIKZ_EDITOR_HOME: home, TIKZ_EDITOR_HIDDEN: process.env.TIKZ_EDITOR_SHOW ? "" : "1", TIKZ_EDITOR_REPORTS: path.join(home, "reports") } as Record<string, string> });
  page = await app.firstWindow();
  await page.waitForFunction(() => (window as any).__store?.get().filePath);
  await page.evaluate(() => (window as any).__store.set({ view: { cx: 0, cy: 0, zoom: 40 } }));
});

test.afterAll(async () => {
  await app?.close();
});

const st = <T>(f: string) => page.evaluate(`(() => { const s = window.__store.get(); return ${f}; })()`) as Promise<T>;
async function at(x: number, y: number): Promise<[number, number]> {
  const b = (await page.getByTestId("canvas").boundingBox())!;
  return [b.x + b.width / 2 + x * 40, b.y + b.height / 2 - y * 40];
}

test("opens the figure given on the command line, draws, saves with ⌘S", async () => {
  expect(await st<string>("s.filePath")).toBe(path.join(work, "graphics/first.tikz"));
  await page.keyboard.press("b");
  for (const [x, y] of [[-2, 0], [0, 1.5], [2, 0]] as const) await page.mouse.click(...(await at(x, y)));
  await page.keyboard.press("Enter");
  expect(await st<string[]>("s.scene.objects.map(o => o.type)")).toEqual(["curve"]);
  await page.keyboard.press("Meta+s");
  await expect.poll(() => existsSync(path.join(work, "graphics/first.tikz"))).toBe(true);
  expect(readFileSync(path.join(work, "graphics/first.tikz"), "utf8")).toContain(".. controls");
});

test("labels: MathJax, and pdflatex for what MathJax can't typeset", async () => {
  // Saved too: the backend compiles with the saved preamble.
  await page.evaluate(async () => {
    const st = (window as any).__store;
    const settings = { ...st.get().settings, preamble: "\\usepackage{amssymb,stmaryrd}", preambleFile: "" };
    await (window as any).tikzApi.call("saveSettings", { settings });
    st.set({ settings });
  });
  await page.keyboard.press("t");
  await page.mouse.click(...(await at(0, -2)));
  await page.keyboard.type("\\mathbb{Z}_p");
  await page.keyboard.press("Enter");
  await expect(page.locator("svg.canvas [data-testid=label-mathjax]")).toHaveCount(1, { timeout: 30_000 });
  // stmaryrd's \fatsemi isn't in MathJax: compiled (TeX found from an app's bare PATH).
  await page.keyboard.press("t");
  await page.mouse.click(...(await at(3, -2)));
  await page.keyboard.type("f \\fatsemi g");
  await page.keyboard.press("Enter");
  await expect(page.locator("svg.canvas image")).toHaveCount(1, { timeout: 30_000 });
});

test("the library works in the app (in-app name prompt)", async () => {
  await page.keyboard.press("Meta+a");
  await page.getByText("Add to library").click();
  await page.getByTestId("prompt").locator("input").fill("arc");
  await page.keyboard.press("Enter");
  await expect.poll(() => existsSync(path.join(home, "library/arc.json"))).toBe(true);
  await page.getByTestId("tab-library").click();
  await expect(page.getByTestId("library-item")).toHaveCount(1);
});

test("a second launch opens its figure in a new tab (the first stays open)", async () => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("l");
  await page.mouse.click(...(await at(-1, -1)));
  await page.mouse.click(...(await at(1, -1)));
  expect(await st<boolean>("s.dirty")).toBe(true);
  const second = path.join(work, "graphics/second.tikz");
  const p = spawn(electronBin, [root, second], { env: { ...process.env, TIKZ_EDITOR_HOME: home }, stdio: "ignore" });
  await new Promise((r) => p.on("exit", r));
  await expect.poll(() => st<string>("s.filePath"), { timeout: 15_000 }).toBe(second);
  expect(await st<number>("s.tabs.length")).toBe(2);
  await expect(page.getByTestId("tab")).toHaveCount(2);
  // The first figure is still there, with its changes, in the first tab.
  await page.getByTestId("tab").first().click();
  expect(await st<string>("s.filePath")).toBe(path.join(work, "graphics/first.tikz"));
  expect(await st<boolean>("s.dirty")).toBe(true);
  await page.keyboard.press("Meta+s");
  await expect.poll(() => readFileSync(path.join(work, "graphics/first.tikz"), "utf8")).toMatch(/\\path\[draw(,line width=0\.6pt)?\] \(-1,-1\) -- \(1,-1\);/);
  await page.getByTestId("tab").nth(1).click();
});

/** Click an item of the app's File menu. */
const fileMenu = (label: string) =>
  app.evaluate(({ Menu }, label) => {
    const file = Menu.getApplicationMenu()!.items.find((i) => i.label === "File")!;
    (file.submenu!.items.find((i) => i.label === label)!.click as any)();
  }, label);

test("File → New Tab and Close Tab (⌘T, ⌘W)", async () => {
  await fileMenu("New Tab");
  await expect(page.getByTestId("tab")).toHaveCount(3);
  expect(await st<string | null>("s.filePath")).toBeNull();
  await fileMenu("Close Tab");
  await expect(page.getByTestId("tab")).toHaveCount(2);
  expect(await st<string>("s.filePath")).toBe(path.join(work, "graphics/second.tikz"));
});

test("a .diag path opens a diagram in its own tab", async () => {
  const diag = path.join(work, "graphics/square.diag");
  const p = spawn(electronBin, [root, diag], { env: { ...process.env, TIKZ_EDITOR_HOME: home }, stdio: "ignore" });
  await new Promise((r) => p.on("exit", r));
  await expect.poll(() => st<string>("s.filePath"), { timeout: 15_000 }).toBe(diag);
  expect(await st<boolean>("!!s.scene.diagram")).toBe(true);
  await expect(page.getByTestId("diagram-mode")).toBeVisible();
  await page.evaluate(() => {
    const s = (window as any).__store;
    const d = s.get().scene.diagram;
    s.commit({ ...s.get().scene, diagram: { ...d, cells: [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 1, text: "B" }], arrows: [{ id: "f", from: "a", to: "b", style: { color: "black", width: 0.4, line: "solid", start: "none", end: "arrow" }, labels: { left: { text: "f" } }, pos: 50, offset: 0, curve: 0, shorten: [0, 100] }] } });
  });
  await page.keyboard.press("Meta+s");
  await expect.poll(() => existsSync(diag) && readFileSync(diag, "utf8")).toContain('\\arrow["f", from=1-1, to=1-2]');
  await fileMenu("Close Tab");
  await expect(page.getByTestId("tab")).toHaveCount(2);
});

test("⌘Enter saves and hides the window", async () => {
  await page.keyboard.press("d");
  await page.mouse.click(...(await at(0, 0)));
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => existsSync(path.join(work, "graphics/second.tikz"))).toBe(true);
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
});

test("closing the window asks about a tab with changes", async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show());
  await page.keyboard.press("d");
  await page.mouse.click(...(await at(1, 1)));
  expect(await st<boolean>("s.dirty")).toBe(true);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].close();
  });
  await expect(page.getByTestId("choice")).toBeVisible();
  // Cancel: the window stays.
  await page.getByTestId("choice-cancel").click();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await page.keyboard.press("Meta+s");
  await expect.poll(() => st<boolean>("s.dirty")).toBe(false);
});
