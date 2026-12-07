// Feedback round 14 (2026-12-07).
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApi, defaultDataDir, legacyDataDir, mergeDataDir } from "../../server/api.ts";

async function tmp() {
  return fs.mkdtemp(path.join(os.tmpdir(), "tikz-r14-"));
}
const item = (name: string, extra = {}) => JSON.stringify({ name, objects: [], created: 1, ...extra }, null, 1) + "\n";

describe("one data folder (library looked empty)", () => {
  it("every entry point uses the app's own folder, TikZ Editor", () => {
    const saved = process.env.TIKZ_EDITOR_HOME;
    delete process.env.TIKZ_EDITOR_HOME;
    try {
      expect(path.basename(defaultDataDir())).toBe("TikZ Editor");
      expect(path.basename(legacyDataDir())).toBe("tikz-editor");
    } finally {
      if (saved !== undefined) process.env.TIKZ_EDITOR_HOME = saved;
    }
  });

  it("merges the old folder's items and settings without deleting or overwriting", async () => {
    const root = await tmp();
    const oldDir = path.join(root, "tikz-editor");
    const dir = path.join(root, "TikZ Editor");
    await fs.mkdir(path.join(oldDir, "library"), { recursive: true });
    await fs.mkdir(path.join(dir, "library"), { recursive: true });
    await fs.writeFile(path.join(oldDir, "library", "torus.json"), item("torus", { old: true }));
    await fs.writeFile(path.join(oldDir, "library", "sphere.json"), item("sphere"));
    await fs.writeFile(path.join(oldDir, "library", "same.json"), item("same"));
    await fs.writeFile(path.join(dir, "library", "torus.json"), item("torus"));
    await fs.writeFile(path.join(dir, "library", "same.json"), item("same"));
    await fs.writeFile(path.join(oldDir, "settings.json"), JSON.stringify({ gridSize: 1, preamble: "old" }));
    await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ preamble: "new" }));

    const api = createApi({ dataDir: dir, legacyDirs: [oldDir] });
    const list = (await api("listLibrary", {})) as { name: string; file: string }[];
    expect(list.map((i) => i.file).sort()).toEqual(["same.json", "sphere.json", "torus (2).json", "torus.json"]);
    expect(list.find((i) => i.file === "torus (2).json")!.name).toBe("torus (2)");
    const s = (await api("getSettings", {})) as any;
    expect(s.preamble).toBe("new");
    expect(s.gridSize).toBe(1);
    // The old folder is untouched.
    expect((await fs.readdir(path.join(oldDir, "library"))).sort()).toEqual(["same.json", "sphere.json", "torus.json"]);

    // Deleted after merging: stays deleted on the next start.
    await api("deleteLibraryItem", { file: "sphere.json" });
    const again = createApi({ dataDir: dir, legacyDirs: [oldDir] });
    const list2 = (await again("listLibrary", {})) as { file: string }[];
    expect(list2.map((i) => i.file)).not.toContain("sphere.json");
    // An item added to the old folder later still comes in.
    await fs.writeFile(path.join(oldDir, "library", "later.json"), item("later"));
    expect(await mergeDataDir(dir, oldDir)).toEqual({ items: ["later.json"], settings: [] });
  });

  it("copies everything into an empty new folder", async () => {
    const root = await tmp();
    const oldDir = path.join(root, "old");
    const dir = path.join(root, "new");
    await fs.mkdir(path.join(oldDir, "library"), { recursive: true });
    await fs.writeFile(path.join(oldDir, "library", "a.json"), item("a"));
    await fs.writeFile(path.join(oldDir, "library", "b.json"), item("b"));
    await fs.writeFile(path.join(oldDir, "library", ".order.json"), JSON.stringify(["b.json", "a.json"]));
    await fs.writeFile(path.join(oldDir, "settings.json"), JSON.stringify({ gridSize: 2 }));
    const api = createApi({ dataDir: dir, legacyDirs: [oldDir] });
    expect(((await api("listLibrary", {})) as any[]).map((i) => i.file)).toEqual(["b.json", "a.json"]);
    expect(((await api("getSettings", {})) as any).gridSize).toBe(2);
  });
});

describe("labels compile with a bare PATH (yalatex-editor opened from the Dock)", () => {
  it("finds TeX without /Library/TeX/texbin on PATH", async () => {
    const { LabelCompiler } = await import("../../server/tex.ts");
    const saved = process.env.PATH;
    process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
    try {
      const c = new LabelCompiler(await tmp());
      const r = await c.compile({ documentClass: "\\documentclass[11pt]{article}", preamble: "" }, [{ key: "a", body: "$a$", opts: "" }]);
      expect(r.errors.a).toBeUndefined();
      expect(r.pages.a).toBe(1);
    } finally {
      process.env.PATH = saved;
    }
  }, 60_000);
});

describe("hexagonal lattice tiles the plane with hexagons", async () => {
  const { Layout } = await import("../../src/diagram/layout");
  const { emptyDiagram, setLattice } = await import("../../src/diagram/model");
  const M = { cell: (c: { text: string }) => ({ w: 0.2 * c.text.length, h: 0.3 }), label: () => ({ w: 0.2, h: 0.2 }) };
  const d = setLattice(emptyDiagram(14), "hex");
  d.cells = [{ id: "a", r: 0, c: 0, text: "ABCDEF" }, { id: "b", r: 1, c: 1, text: "B" }];
  const L = new Layout(d, M as any);
  const key = (p: { x: number; y: number }) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`;

  it("neighbouring hexagons share corners (no gaps, no overlaps)", () => {
    for (let r = -3; r <= 3; r++)
      for (let c = -6; c <= 6; c++) {
        if ((((r + c) % 2) + 2) % 2) continue;
        const [t, ur, lr, b, ll, ul] = L.hexCorners(r, c).map(key);
        const right = L.hexCorners(r, c + 2).map(key);
        const below = L.hexCorners(r + 1, c + 1).map(key);
        const above = L.hexCorners(r - 1, c + 1).map(key);
        expect([right[5], right[4]]).toEqual([ur, lr]);
        expect([below[5], below[0]]).toEqual([b, lr]);
        expect([above[4], above[3]]).toEqual([t, ur]);
        void ll; void ul;
      }
  });

  it("the cell under a point is the hexagon that holds it", () => {
    for (let r = -2; r <= 2; r++)
      for (let c = -4; c <= 4; c++) {
        if ((((r + c) % 2) + 2) % 2) continue;
        const h = L.hexCorners(r, c);
        const ctr = { x: L.x(c), y: L.y(r) };
        // Points just inside each corner.
        for (const p of h) expect(L.rcAt({ x: ctr.x + 0.95 * (p.x - ctr.x), y: ctr.y + 0.95 * (p.y - ctr.y) })).toEqual({ r, c });
      }
  });
});

describe("fills follow the objects around them (Live Paint)", async () => {
  const { regionAt } = await import("../../src/model/region");
  const { followFills, linkedFill, fillIndex, sameFill, outlineOf, polyArea } = await import("../../src/model/fills");
  const { freshCopies } = await import("../../src/model/copies");
  const { sceneToTikz, tikzToScene } = await import("../../src/tikz/export");
  const { DEFAULT_STYLE } = await import("../../src/model/types");
  type Obj = import("../../src/model/types").Obj;
  const circle = (id: string, x: number, y: number, r = 1.2): Obj => ({ id, type: "ellipse", style: { ...DEFAULT_STYLE }, c: { x, y }, rx: r, ry: r, rot: 0 });
  // Three circles; the middle region between them (the screenshots).
  const three = () => [circle("a", 0, 0.7), circle("b", -0.6, -0.35), circle("c", 0.6, -0.35)];
  const middle = { x: 0, y: 0 };

  it("a fill between three circles is linked to them and redone when one moves", () => {
    const objs = three();
    const r = regionAt(objs, middle)!;
    expect(r.whole).toBeUndefined();
    expect(r.ids.sort()).toEqual(["a", "b", "c"]);
    const f = linkedFill(r, middle, { fill: "red!30" }, "f");
    const scene = { version: 1 as const, objects: [f, ...objs] };
    const before = polyArea(outlineOf(f)!);
    // Move circle c to the right: the middle (inside all three) gets smaller.
    const moved = { ...scene, objects: scene.objects.map((o) => (o.id === "c" ? { ...(o as any), c: { x: 1.0, y: -0.35 } } : o)) };
    const next = followFills(moved, scene, true);
    const nf = next.objects.find((o) => o.id === "f")!;
    const after = polyArea(outlineOf(nf)!);
    expect(after).toBeLessThan(before * 0.9);
    // Exactly the region the bucket would find there now.
    const fresh = regionAt(moved.objects.filter((o) => o.id !== "f"), (nf as any).fillOf.at)!;
    expect(after).toBeCloseTo(polyArea(outlineOf(linkedFill(fresh, middle, { fill: "red!30" }, "x"))!), 3);
    expect(nf.style.fill).toBe("red!30");
    // Many small steps (a drag) keep tracking it.
    let cur = next;
    for (let k = 1; k <= 10; k++) {
      const step = { ...cur, objects: cur.objects.map((o) => (o.id === "a" ? { ...(o as any), c: { x: 0.03 * k, y: 0.7 + 0.03 * k } } : o)) };
      cur = followFills(step, cur, false);
    }
    const g = cur.objects.find((o) => o.id === "f") as any;
    expect(regionAt(cur.objects.filter((o) => o.id !== "f"), g.fillOf.at)!.ids.sort()).toEqual(["a", "b", "c"]);
  });

  it("the gap between three overlapping circles (the screenshot) follows a moved circle", () => {
    const s3 = Math.sqrt(3);
    const objs = [circle("a", 0, 1.9 / s3, 1), circle("b", -0.95, -1.9 / (2 * s3), 1), circle("c", 0.95, -1.9 / (2 * s3), 1)];
    const r = regionAt(objs, middle)!;
    expect(r.ids.sort()).toEqual(["a", "b", "c"]);
    const f = linkedFill(r, middle, { fill: "green!30" }, "f");
    const scene = { version: 1 as const, objects: [f, ...objs] };
    const a0 = polyArea(outlineOf(f)!);
    let cur: typeof scene = scene;
    for (let k = 1; k <= 8; k++) {
      const step = { ...cur, objects: cur.objects.map((o) => (o.id === "a" ? { ...(o as any), c: { x: 0, y: 1.9 / s3 - 0.01 * k } } : o)) };
      cur = followFills(step, cur, k === 8) as typeof scene;
    }
    const nf = cur.objects.find((o) => o.id === "f") as any;
    expect(polyArea(outlineOf(nf)!)).toBeLessThan(a0 * 0.9);
    expect(regionAt(cur.objects.filter((o) => o.id !== "f"), nf.fillOf.at)!.ids.sort()).toEqual(["a", "b", "c"]);
  });

  it("a fill moved by hand comes loose; copies follow copies", () => {
    const objs = three();
    const f = linkedFill(regionAt(objs, middle)!, middle, { fill: "blue!30" }, "f");
    const scene = { version: 1 as const, objects: [f, ...objs] };
    const dragged = { ...scene, objects: scene.objects.map((o) => (o.id === "f" ? { ...(o as any), pts: (o as any).pts?.map((p: any) => ({ x: p.x + 1, y: p.y })), nodes: (o as any).nodes?.map((n: any) => ({ ...n, p: { x: n.p.x + 1, y: n.p.y } })) } : o)) };
    const n = followFills(dragged, scene, true);
    expect((n.objects.find((o) => o.id === "f") as any).fillOf).toBeUndefined();
    const copies = freshCopies(scene.objects, { a: 1, b: 0, c: 0, d: 1, e: 5, f: 0 });
    const cf = copies[0] as any;
    expect([...cf.fillOf.ids].sort()).toEqual(copies.slice(1).map((o) => o.id).sort());
    expect(cf.fillOf.at.x).toBeGreaterThan(4);
    expect((freshCopies([f], { a: 1, b: 0, c: 0, d: 1, e: 5, f: 0 })[0] as any).fillOf).toBeUndefined();
  });

  it("goes in front of fills it would hide behind; filling again finds the same fill", () => {
    const objs = three();
    objs[0] = { ...objs[0], style: { ...objs[0].style, fill: "yellow" } }; // circle a filled
    const r = regionAt(objs, middle)!;
    expect(fillIndex(objs, r, middle)).toBe(1); // above a, below b and c
    const plain = three();
    expect(fillIndex(plain, regionAt(plain, middle)!, middle)).toBe(0);
    const f = linkedFill(r, middle, { fill: "red!30" }, "f");
    expect(sameFill([f, ...objs], r, middle)?.id).toBe("f");
    // A region of a different size there isn't the same fill.
    const r2 = regionAt(objs, { x: 0, y: 1.5 })!;
    expect(sameFill([f, ...objs], r2, { x: 0, y: 1.5 })).toBeNull();
  });

  it("saves as a plain filled path and loads back linked", () => {
    const objs = three();
    const f = linkedFill(regionAt(objs, middle)!, middle, { fill: "red!30" }, "f");
    const text = sceneToTikz({ version: 1, objects: [f, ...objs] });
    expect(text).toMatch(/\\path\[fill=red!30\]/);
    const back = tikzToScene(text)!;
    expect([...(back.objects[0] as any).fillOf.ids].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("thickness 4 out of the box", async () => {
  const { DEFAULT_ARROW_STYLE, emptyDiagram, newArrow } = await import("../../src/diagram/model");
  const { LINE_WIDTHS } = await import("../../src/model/types");
  const { diagramToFile, fileToDiagram } = await import("../../src/diagram/export");
  const { Layout } = await import("../../src/diagram/layout");
  it("new diagram arrows are thickness 4; old files keep theirs", () => {
    expect(DEFAULT_ARROW_STYLE.width).toBe(LINE_WIDTHS[3].pt);
    expect(newArrow("a", "b").style.width).toBe(0.6);
    const d = { ...emptyDiagram(14), cells: [{ id: "a", r: 0, c: 0, text: "A" }, { id: "b", r: 0, c: 1, text: "B" }] };
    const old = { ...d, arrows: [{ ...newArrow("a", "b"), style: { ...DEFAULT_ARROW_STYLE, width: 0.4 } }] };
    const M = { cell: () => ({ w: 0.2, h: 0.3 }), label: () => ({ w: 0.2, h: 0.2 }) };
    const text = diagramToFile(old, new Layout(old, M as any));
    expect(text).not.toContain("line width");
    expect(fileToDiagram(text)!.arrows[0].style.width).toBe(0.4);
    const fresh = { ...d, arrows: [newArrow("a", "b")] };
    expect(diagramToFile(fresh, new Layout(fresh, M as any))).toContain("line width=0.6pt");
  });
});

describe("instant math previews", async () => {
  const { previewTeX, macroDefinitions } = await import("../../src/labels/mathjax");
  it("turns a label's text into MathJax TeX", () => {
    expect(previewTeX("x^2", false)).toBe("x^2");
    expect(previewTeX("Consider $x$ here", false)).toBe("\\text{Consider }x\\text{ here}");
    expect(previewTeX("torus", true)).toBe("\\text{torus}");
  });
  it("takes macros from the preamble and the user's own packages", async () => {
    const dir = await tmp();
    await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ preamble: "\\usepackage{amssymb}\\newcommand{\\Z}{\\mathbb{Z}}\\usepackage[notes]{yalatex}" }));
    const api = createApi({ dataDir: dir, legacyDirs: [] });
    const defs = macroDefinitions((await api("previewMacros", {})) as string);
    expect(defs).toContain("\\renewcommand{\\Z}{\\mathbb{Z}}");
    // yalatex (in ~/Library/texmf) brings \R, when it's installed here.
    const { execFileSync } = await import("node:child_process");
    let have = false;
    try { have = execFileSync("/Library/TeX/texbin/kpsewhich", ["yalatex.sty"]).toString().startsWith(os.homedir()); } catch { /* no TeX */ }
    if (have) expect(defs.some((d) => d.startsWith("\\renewcommand{\\R}"))).toBe(true);
  });
});
