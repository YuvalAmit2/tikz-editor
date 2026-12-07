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
