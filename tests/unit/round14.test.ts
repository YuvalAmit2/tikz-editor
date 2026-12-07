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
