// ⌘⇧B: save a bug report without stopping to write one: a folder
// tikz-<time>/ in the bug report folder (Settings) with the editor's state, the
// figure, its TikZ, the recent events and (in the app) a screenshot.
import { call } from "./api/client";
import { diagramToFile } from "./diagram/export";
import { layoutOf } from "./diagram/labels";
import { sceneToTikz } from "./tikz/export";
import { store } from "./store";
import { log, traceEvents } from "./trace";

let enabled: Promise<boolean> | null = null;
/** Bug reports exist only on the owner's machine (the server says so). */
export function reportsEnabled(): Promise<boolean> {
  return (enabled ??= call<boolean>("reportsEnabled").catch(() => false));
}

export async function saveReport() {
  if (!(await reportsEnabled())) return;
  const s = store.get();
  const stamp = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const name = `tikz-${stamp.getFullYear()}-${p(stamp.getMonth() + 1)}-${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}${p(stamp.getSeconds())}`;
  const { scene, ...rest } = s;
  const state = {
    time: stamp.toString(),
    ...Object.fromEntries(
      Object.entries(rest).filter(([, v]) => typeof v !== "function" && !(typeof v === "object" && v && "resolve" in v)),
    ),
    objects: scene.objects.length,
    window: { w: window.innerWidth, h: window.innerHeight },
  };
  const files: Record<string, string> = {
    "state.json": JSON.stringify(state, null, 1),
    "scene.json": JSON.stringify(scene, null, 1),
    "trace.json": JSON.stringify(traceEvents(), null, 1),
    "app.json": JSON.stringify({ userAgent: navigator.userAgent, url: location.href, language: navigator.language, devicePixelRatio: window.devicePixelRatio }, null, 1),
  };
  try {
    files["figure.tikz"] = scene.diagram ? diagramToFile(scene.diagram, layoutOf(scene.diagram)) : sceneToTikz(scene);
  } catch (e) {
    files["figure.tikz"] = "% could not export: " + (e as Error).message;
  }
  try {
    const r = await call<{ dir: string }>("saveReport", { name, files });
    log("report", r.dir);
    const folder = r.dir.split(/[\\/]/).filter(Boolean).pop() ?? r.dir;
    const copied = await navigator.clipboard.writeText(folder).then(() => true, () => false);
    store.flash(`Report saved: ${r.dir.replace(/^\/Users\/[^/]+/, "~")}${copied ? ` (folder name ${folder} copied)` : ""}`);
  } catch (e) {
    store.flash(`Couldn't save the report: ${(e as Error).message}`);
  }
}
