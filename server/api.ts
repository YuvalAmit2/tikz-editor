// The backend API. The same handlers serve Electron (over IPC) and the
// browser dev mode (over HTTP via the Vite plugin).

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { withDefaults, type Settings } from "../src/model/settings.ts";
import { execFile } from "node:child_process";
import { extractPreamble, LabelCompiler, texEnv, type LabelJob, type PreambleSpec } from "./tex.ts";

export interface Platform {
  /** Folder for settings.json and caches. */
  dataDir: string;
  /** Native file dialogs (Electron only). */
  showSaveDialog?: (defaultPath: string) => Promise<string | null>;
  showOpenDialog?: () => Promise<string | null>;
  /** File given on the command line, if any. */
  startupFile?: string | null;
  /** A PNG of the window (Electron only), for bug reports. */
  capture?: () => Promise<Buffer | null>;
}

/** The one data folder (settings, library, label cache) for every way the
 *  editor runs: the app, `vite` dev mode and yalatex-editor's embedded copy.
 *  It's the Electron app's own userData folder ("TikZ Editor"). */
export function defaultDataDir(): string {
  if (process.env.TIKZ_EDITOR_HOME) return process.env.TIKZ_EDITOR_HOME;
  return path.join(appDataRoot(), "TikZ Editor");
}

/** The folder dev mode and the embedded copy used before 2026-12-07. */
export function legacyDataDir(): string {
  return path.join(appDataRoot(), "tikz-editor");
}

function appDataRoot(): string {
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support");
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

/** Where bug reports go, or null when the feature is off: it exists only on
 *  the owner's machine, which has ~/latex/feedback/bug-reports (tests set
 *  TIKZ_EDITOR_REPORTS instead; `home` is for tests). */
export async function reportBase(custom = "", home = os.homedir(), env = process.env): Promise<string | null> {
  if (env.TIKZ_EDITOR_REPORTS) return expandHome(env.TIKZ_EDITOR_REPORTS);
  const owner = path.join(home, "latex", "feedback", "bug-reports");
  const isDir = await fs.stat(owner).then((x) => x.isDirectory(), () => false);
  return isDir ? expandHome(custom || owner) : null;
}

/** Bring library items and settings from an older data folder into `dir`.
 *  Nothing is deleted or overwritten: an item whose file name is taken (with
 *  other content) comes in under a new name, and settings only fill in keys
 *  `dir` doesn't have. Old files already brought in (listed in
 *  `.merged.json`) aren't brought in again, so deleting one stays deleted. */
export async function mergeDataDir(dir: string, oldDir: string): Promise<{ items: string[]; settings: string[] }> {
  const done = { items: [] as string[], settings: [] as string[] };
  if (path.resolve(dir) === path.resolve(oldDir)) return done;
  const readJson = async (f: string) => JSON.parse(await fs.readFile(f, "utf8"));
  const markerPath = path.join(dir, ".merged.json");
  const marker: { items: string[]; settings: boolean } = await readJson(markerPath).catch(() => ({ items: [], settings: false }));
  marker.items ??= [];

  // Settings: keys the new folder doesn't have yet (once).
  const oldSettings = await readJson(path.join(oldDir, "settings.json")).catch(() => null);
  if (oldSettings && typeof oldSettings === "object" && !marker.settings) {
    const cur = await readJson(path.join(dir, "settings.json")).catch(() => null);
    const next = { ...(cur && typeof cur === "object" ? cur : {}) };
    for (const [k, v] of Object.entries(oldSettings)) if (!(k in next)) { next[k] = v; done.settings.push(k); }
    if (done.settings.length) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify(next, null, 2) + "\n");
    }
    marker.settings = true;
  }

  // Library items (the default library folders only).
  const oldLib = path.join(oldDir, "library");
  const newLib = path.join(dir, "library");
  const files = (await fs.readdir(oldLib).catch(() => [] as string[])).filter((f) => f.endsWith(".json") && !f.startsWith("."));
  const added: string[] = [];
  for (const f of files) {
    if (marker.items.includes(f)) continue;
    const text = await fs.readFile(path.join(oldLib, f), "utf8").catch(() => null);
    if (text == null) continue;
    await fs.mkdir(newLib, { recursive: true });
    let target = f;
    for (let n = 2; ; n++) {
      const existing = await fs.readFile(path.join(newLib, target), "utf8").catch(() => null);
      if (existing == null) {
        let out = text;
        if (target !== f) {
          // Same name, other figure: keep both, with " (n)" on the newcomer.
          try { const item = JSON.parse(text); item.name = `${item.name ?? f.slice(0, -5)} (${n - 1})`; out = JSON.stringify(item, null, 1) + "\n"; } catch { /* keep as is */ }
        }
        await fs.writeFile(path.join(newLib, target), out, { flag: "wx" });
        added.push(target);
        done.items.push(f);
        break;
      }
      if (existing === text) break; // already there
      target = `${f.slice(0, -5)} (${n}).json`;
    }
    marker.items.push(f);
  }
  // Keep the old order for what came in, after the new folder's own order.
  if (added.length) {
    const oldOrder: string[] = await readJson(path.join(oldLib, ".order.json")).catch(() => []);
    const newOrderPath = path.join(newLib, ".order.json");
    const newOrder: string[] | null = await readJson(newOrderPath).catch(() => null);
    if (Array.isArray(newOrder) && Array.isArray(oldOrder)) {
      const extra = oldOrder.filter((f) => added.includes(f) && !newOrder.includes(f));
      if (extra.length) await fs.writeFile(newOrderPath, JSON.stringify([...newOrder, ...extra], null, 1) + "\n");
    } else if (!newOrder && Array.isArray(oldOrder) && oldOrder.length) {
      await fs.writeFile(newOrderPath, JSON.stringify(oldOrder.filter((f) => added.includes(f)), null, 1) + "\n", { flag: "wx" }).catch(() => {});
    }
  }
  if (oldSettings || files.length) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(markerPath, JSON.stringify(marker, null, 1) + "\n");
  }
  return done;
}

export function createApi(platform: Platform & { legacyDirs?: string[] }) {
  // The real data folder also takes in what the old one had (see mergeDataDir).
  const legacy = platform.legacyDirs ?? (path.resolve(platform.dataDir) === path.resolve(defaultDataDir()) && !process.env.TIKZ_EDITOR_HOME ? [legacyDataDir()] : []);
  let ready: Promise<unknown> | null = legacy.length
    ? (async () => { for (const d of legacy) await mergeDataDir(platform.dataDir, d).catch((e) => console.error("tikz-editor: merging", d, e)); })()
    : null;
  const compiler = new LabelCompiler(path.join(platform.dataDir, "cache"));
  const settingsPath = path.join(platform.dataDir, "settings.json");

  async function getSettings(): Promise<Settings> {
    try {
      return withDefaults(JSON.parse(await fs.readFile(settingsPath, "utf8")));
    } catch {
      return withDefaults(undefined);
    }
  }

  async function preambleSpec(s: Settings): Promise<PreambleSpec> {
    if (s.preambleFile) {
      const tex = await fs.readFile(expandHome(s.preambleFile), "utf8");
      return extractPreamble(tex);
    }
    return { documentClass: s.documentClass, preamble: s.preamble };
  }

  async function libraryDir(): Promise<string> {
    const s = await getSettings();
    const dir = s.libraryDir ? expandHome(s.libraryDir) : path.join(platform.dataDir, "library");
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }
  /** File name for a library item: its name, made safe. */
  const itemFile = (name: string) =>
    name
      .trim()
      .replace(/[^\p{L}\p{N} _.-]+/gu, "-")
      .replace(/^\.+/, "")
      .slice(0, 80) + ".json";

  /** The library's order: file names, first to last. */
  const ORDER = ".order.json"; // item files never start with a dot
  async function readOrder(dir: string): Promise<string[]> {
    try {
      const v = JSON.parse(await fs.readFile(path.join(dir, ORDER), "utf8"));
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  const handlers: Record<string, (p: any) => Promise<unknown>> = {
    /** All library items (each a JSON file in the library folder), newest first. */
    async listLibrary() {
      const dir = await libraryDir();
      const out: unknown[] = [];
      for (const f of await fs.readdir(dir)) {
        if (!f.endsWith(".json") || f === ORDER) continue;
        try {
          const item = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
          if (item && Array.isArray(item.objects)) out.push({ ...item, file: f });
        } catch {
          // ignore broken files
        }
      }
      // In the order you put them in (.order.json); new ones first, newest first.
      const order = await readOrder(dir);
      const rank = (f: string) => {
        const i = order.indexOf(f);
        return i < 0 ? -1 : i;
      };
      out.sort((a: any, b: any) => rank(a.file) - rank(b.file) || (b.created ?? 0) - (a.created ?? 0));
      return out;
    },
    /** Keep the library in this order (file names). */
    async setLibraryOrder(p: { files: string[] }) {
      const dir = await libraryDir();
      await fs.writeFile(path.join(dir, ORDER), JSON.stringify(p.files.map((f) => path.basename(f)), null, 1) + "\n");
      return true;
    },
    /** Give an item a new name (its file is renamed too; it keeps its place). */
    async renameLibraryItem(p: { file: string; name: string }) {
      const dir = await libraryDir();
      const old = path.basename(p.file);
      const file = itemFile(p.name);
      if (file === ".json") throw new Error("Give the figure a name");
      const item = JSON.parse(await fs.readFile(path.join(dir, old), "utf8"));
      if (file !== old && (await fs.stat(path.join(dir, file)).catch(() => null))) throw new Error(`There's already one called “${p.name}”`);
      await fs.writeFile(path.join(dir, file), JSON.stringify({ ...item, name: p.name.trim() }, null, 1) + "\n");
      if (file !== old) {
        await fs.rm(path.join(dir, old), { force: true });
        const order = await readOrder(dir);
        if (order.includes(old)) await fs.writeFile(path.join(dir, ORDER), JSON.stringify(order.map((f) => (f === old ? file : f)), null, 1) + "\n");
      }
      return file;
    },
    async saveLibraryItem(p: { item: { name: string } }) {
      const dir = await libraryDir();
      const file = itemFile(p.item.name);
      if (file === ".json") throw new Error("Give the figure a name");
      await fs.writeFile(path.join(dir, file), JSON.stringify(p.item, null, 1) + "\n");
      return file;
    },
    async deleteLibraryItem(p: { file: string }) {
      const dir = await libraryDir();
      const f = path.basename(p.file);
      await fs.rm(path.join(dir, f), { force: true });
      return true;
    },
    async getSettings() {
      return getSettings();
    },
    /** ⌘⇧B: a folder of files (state, recent events, ...) and a screenshot, for debugging. */
    async saveReport(p: { name: string; files: Record<string, string> }) {
      const s = await getSettings();
      const base = await reportBase(s.reportDir);
      if (!base) throw new Error("Bug reports are only for the app's owner");
      const dir = path.join(base, p.name.replace(/[^\w.-]/g, "-"));
      await fs.mkdir(dir, { recursive: true });
      for (const [f, text] of Object.entries(p.files)) await fs.writeFile(path.join(dir, path.basename(f)), text);
      const png = platform.capture ? await platform.capture().catch(() => null) : null;
      if (png) await fs.writeFile(path.join(dir, "screenshot.png"), png);
      return { dir, screenshot: !!png };
    },
    /** Is the bug-report feature on? Only where ~/latex/feedback/bug-reports exists. */
    async reportsEnabled() {
      return !!(await reportBase((await getSettings()).reportDir));
    },
    async saveSettings(p: { settings: Settings }) {
      await fs.mkdir(platform.dataDir, { recursive: true });
      await fs.writeFile(settingsPath, JSON.stringify(p.settings, null, 2) + "\n");
      return true;
    },
    /** The preamble's text with the packages and files it loads from your own
     *  folders (yalatex.sty, ya-macros.tex…): MathJax previews take the macros. */
    async previewMacros() {
      const spec = await preambleSpec(await getSettings());
      return gatherTex(spec.preamble);
    },
    async compileLabels(p: { labels: LabelJob[] }) {
      const spec = await preambleSpec(await getSettings());
      return compiler.compile(spec, p.labels);
    },
    async readFile(p: { path: string }) {
      return fs.readFile(expandHome(p.path), "utf8");
    },
    async writeFile(p: { path: string; content: string }) {
      const f = expandHome(p.path);
      await fs.mkdir(path.dirname(f), { recursive: true });
      await fs.writeFile(f, p.content);
      return true;
    },
    async fileExists(p: { path: string }) {
      return fs.access(expandHome(p.path)).then(
        () => true,
        () => false,
      );
    },
    async startupFile() {
      return platform.startupFile ?? null;
    },
    async showSaveDialog(p: { defaultPath: string }) {
      return platform.showSaveDialog ? platform.showSaveDialog(p.defaultPath) : undefined;
    },
    async showOpenDialog() {
      return platform.showOpenDialog ? platform.showOpenDialog() : undefined;
    },
  };

  return async function handle(method: string, params: unknown): Promise<unknown> {
    const h = handlers[method];
    if (!h) throw new Error(`Unknown API method: ${method}`);
    if (ready) { await ready; ready = null; }
    return h(params ?? {});
  };
}

/** Where TeX finds a file (kpsewhich), or null. */
function kpsewhich(name: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("kpsewhich", [name], { env: texEnv(), timeout: 5000 }, (err, out) => resolve(err ? null : out.trim().split("\n")[0] || null));
  });
}

const gathered = new Map<string, { at: number; text: string }>();
/** `tex` plus the text of the packages and \input files it loads that are
 *  yours (under your home folder, not TeX Live's), and theirs in turn. */
async function gatherTex(tex: string): Promise<string> {
  const hit = gathered.get(tex);
  if (hit && Date.now() - hit.at < 5000) return hit.text;
  const home = os.homedir();
  const seen = new Set<string>();
  const parts: string[] = [];
  const visit = async (text: string, depth: number) => {
    parts.push(text);
    if (depth > 3) return;
    const t = text.replace(/(^|[^\\])%.*$/gm, "$1");
    const names: string[] = [];
    for (const m of t.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)) for (const n of m[1].split(",")) if (n.trim()) names.push(n.trim() + ".sty");
    for (const m of t.matchAll(/\\input\s*\{([^}]*)\}/g)) names.push(/\.\w+$/.test(m[1].trim()) ? m[1].trim() : m[1].trim() + ".tex");
    for (const n of names) {
      if (seen.has(n)) continue;
      seen.add(n);
      const f = await kpsewhich(n);
      if (!f) continue;
      const real = await fs.realpath(f).catch(() => f);
      if (!real.startsWith(home) && !f.startsWith(home)) continue;
      const body = await fs.readFile(f, "utf8").catch(() => null);
      if (body != null && body.length < 2_000_000) await visit(body, depth + 1);
    }
  };
  await visit(tex, 0);
  const text = parts.join("\n");
  gathered.set(tex, { at: Date.now(), text });
  return text;
}

function expandHome(p: string): string {
  return p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;
}
