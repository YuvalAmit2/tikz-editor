// ⌘⇧B: save a bug report without stopping to write one: a folder
// tikz-<time>/ in the bug report folder (Settings) with the editor's state, the
// figure, its TikZ, the recent events and (in the app) a screenshot.
import { call } from "./api/client";
import { sceneToTikz } from "./tikz/export";
import { store } from "./store";
import { log, traceEvents } from "./trace";

export async function saveReport() {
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
  };
  try {
    files["figure.tikz"] = sceneToTikz(scene);
  } catch (e) {
    files["figure.tikz"] = "% could not export: " + (e as Error).message;
  }
  try {
    const r = await call<{ dir: string }>("saveReport", { name, files });
    log("report", r.dir);
    store.flash(`Report saved: ${r.dir.replace(/^\/Users\/[^/]+/, "~")}`);
  } catch (e) {
    store.flash(`Couldn't save the report: ${(e as Error).message}`);
  }
}
