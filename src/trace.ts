// A short trace of what just happened (keys, clicks, tool and selection
// changes, errors), kept in memory for the ⌘⇧B bug report.
import { store } from "./store";

interface Ev {
  t: string;
  what: string;
  data?: unknown;
}

const events: Ev[] = [];
const MAX = 400;

export function log(what: string, data?: unknown) {
  events.push({ t: new Date().toISOString().slice(11, 23), what, ...(data === undefined ? {} : { data }) });
  if (events.length > MAX) events.shift();
}

export const traceEvents = () => events.slice();

let started = false;
export function startTrace() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener(
    "keydown",
    (e) => log("key", [e.metaKey && "cmd", e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.key].filter(Boolean).join("+")),
    true,
  );
  window.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.target as HTMLElement | null;
      const btn = el?.closest?.("button,[data-testid]") as HTMLElement | null;
      log("pointerdown", { tool: store.get().tool, button: e.button, target: btn?.dataset?.testid ?? btn?.title ?? el?.tagName });
    },
    true,
  );
  window.addEventListener("error", (e) => log("error", String(e.message)));
  window.addEventListener("unhandledrejection", (e) => log("rejection", String((e.reason as Error)?.message ?? e.reason)));
  for (const k of ["error", "warn"] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: unknown[]) => {
      log("console." + k, a.map((x) => (typeof x === "string" ? x : x instanceof Error ? x.message : JSON.stringify(x)?.slice(0, 300))).join(" "));
      orig(...a);
    };
  }
  let prev = store.get();
  store.subscribe(() => {
    const s = store.get();
    if (s.tool !== prev.tool) log("tool", s.tool);
    if (s.scene !== prev.scene) log("scene", { objects: s.scene.objects.length });
    if (s.selection !== prev.selection) log("selection", s.selection);
    if (s.message && s.message !== prev.message) log("message", s.message);
    if (s.activeTab !== prev.activeTab) log("tab", s.activeTab);
    prev = s;
  });
}
