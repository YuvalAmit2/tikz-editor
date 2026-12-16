// Bug reports: only on the owner's machine; the folder name goes to the clipboard.
import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { method: string; params: any }[] = [];
let enabled = true;
vi.mock("../../src/api/client", () => ({
  call: async (method: string, params: any) => {
    calls.push({ method, params });
    if (method === "reportsEnabled") return enabled;
    return { dir: "/Users/someone/latex/feedback/bug-reports/tikz-2026-12-16-101010", screenshot: false };
  },
  isElectron: false,
}));

import { reportBase } from "../../server/api";
import { saveReport } from "../../src/report";
import { store } from "../../src/store";

describe("bug reports", () => {
  it("exist only where ~/latex/feedback/bug-reports does", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "rep-"));
    expect(await reportBase("", home, {})).toBeNull();
    mkdirSync(path.join(home, "latex", "feedback", "bug-reports"), { recursive: true });
    expect(await reportBase("", home, {})).toBe(path.join(home, "latex", "feedback", "bug-reports"));
    expect(await reportBase("/x/y", home, {})).toBe("/x/y");
    expect(await reportBase("", "/nonexistent-home", { TIKZ_EDITOR_REPORTS: "/t" })).toBe("/t"); // tests only
  });

  beforeEach(() => {
    calls.length = 0;
    const written: string[] = [];
    vi.stubGlobal("navigator", { userAgent: "test", language: "en", clipboard: { writeText: async (t: string) => void written.push(t) } });
    vi.stubGlobal("window", { innerWidth: 1, innerHeight: 1, devicePixelRatio: 1 });
    vi.stubGlobal("location", { href: "http://x/" });
    (globalThis as any).__written = written;
  });

  it("copies the folder name and says so; the report has the scene, state and logs", async () => {
    await saveReport();
    const save = calls.find((c) => c.method === "saveReport")!;
    expect(Object.keys(save.params.files)).toEqual(expect.arrayContaining(["state.json", "scene.json", "trace.json", "figure.tikz", "app.json"]));
    expect((globalThis as any).__written).toEqual(["tikz-2026-12-16-101010"]);
    expect(store.get().message).toContain("tikz-2026-12-16-101010 copied");
  });

  it("does nothing when the feature is off (not the owner's machine)", async () => {
    enabled = false;
    vi.resetModules();
    const fresh = await import("../../src/report");
    expect(await fresh.reportsEnabled()).toBe(false);
    await fresh.saveReport();
    expect(calls.some((c) => c.method === "saveReport")).toBe(false);
    enabled = true;
  });
});
