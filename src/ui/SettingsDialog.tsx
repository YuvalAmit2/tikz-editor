import { useEffect, useRef, useState } from "react";
import { saveSettings } from "../actions";
import { type Settings } from "../model/settings";
import { reportsEnabled } from "../report";
import { store, useStore } from "../store";

export function SettingsDialog() {
  const show = useStore((s) => s.showSettings);
  const settings = useStore((s) => s.settings);
  if (!show) return null;
  return <Dialog initial={settings} />;
}

function Dialog({ initial }: { initial: Settings }) {
  const [s, setS] = useState(initial);
  const [reports, setReports] = useState(false);
  useEffect(() => void reportsEnabled().then(setReports), []);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const close = () => store.set({ showSettings: false });
  const latest = useRef(s);
  latest.current = s;
  // Close at once (so the next key goes to the canvas); the save finishes in the background.
  const saveAndClose = async () => {
    const next = latest.current;
    close();
    await saveSettings(next);
  };
  // Esc closes and keeps the changes (like closing a settings window).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      void saveAndClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const bool = (k: keyof Settings, label: string, hint?: string) => (
    <label className="row check">
      <input type="checkbox" checked={s[k] as boolean} onChange={(e) => set(k, e.target.checked as never)} />
      <span>
        {label}
        {hint && <span className="muted small"> — {hint}</span>}
      </span>
    </label>
  );
  return (
    <div className="modal-back" onMouseDown={() => void saveAndClose()}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} data-testid="settings">
        <h3>Settings</h3>

        <h4>Tools</h4>
        {bool("returnToSelect", "Return to the Select tool after placing an object")}

        {bool("showKeys", "Show keyboard shortcuts on buttons")}
        {s.showKeys && (
          <div className="sub-rows">
            {bool("showToolbarKeys", "In the toolbar")}
            {bool("showStyleKeys", "In the style panel")}
          </div>
        )}

        <h4>Grid and snapping</h4>
        <label className="row">
          <span>Grid spacing (cm)</span>
          <input type="number" step="0.05" min="0.05" value={s.gridSize} onChange={(e) => set("gridSize", Math.max(0.01, parseFloat(e.target.value) || 0.25))} />
        </label>
        {bool("showGrid", "Show grid")}
        {bool("snapToGrid", "Snap to grid")}
        {bool("snapToObjects", "Snap to objects", "vertices, midpoints, centres, intersections")}

        <h4>Labels</h4>
        {bool("enterCommitsLabel", "Enter finishes a label", "Shift+Enter for a new line")}
        <label className="row col">
          <span>Document class line</span>
          <input type="text" value={s.documentClass} onChange={(e) => set("documentClass", e.target.value)} spellCheck={false} />
        </label>
        <label className="row col">
          <span>Preamble</span>
          <textarea rows={4} value={s.preamble} onChange={(e) => set("preamble", e.target.value)} spellCheck={false} />
        </label>
        <label className="row col">
          <span>
            …or use the preamble of this .tex file <span className="muted small">(overrides the two fields above)</span>
          </span>
          <input type="text" placeholder="~/notes/main.tex" value={s.preambleFile} onChange={(e) => set("preambleFile", e.target.value)} spellCheck={false} />
        </label>

        <label className="row col">
          <span>Snippet file</span>
          <input type="text" placeholder="None (VS Code format, e.g. ~/latex/yalatex/editor/snippets.json)" value={s.snippetFile} onChange={(e) => set("snippetFile", e.target.value)} spellCheck={false} />
        </label>

        <h4>Library</h4>
        <label className="row col">
          <span>Library folder</span>
          <input type="text" placeholder="In the app's data folder" value={s.libraryDir} onChange={(e) => set("libraryDir", e.target.value)} spellCheck={false} />
        </label>
        {reports && <label className="row col">
          <span>Bug report folder <span className="muted small">(⌘⇧B)</span></span>
          <input type="text" placeholder="In the app's data folder" value={s.reportDir} onChange={(e) => set("reportDir", e.target.value)} spellCheck={false} />
        </label>}

        <h4>Page</h4>
        <label className="row">
          <span>Text width of your documents (cm)</span>
          <input type="number" step="0.1" value={s.textWidthCm} onChange={(e) => set("textWidthCm", parseFloat(e.target.value) || 15)} />
        </label>
        {bool("showTextWidthGuide", "Show the text-width guide on the canvas")}
        <label className="row">
          <span>Text height of your documents (cm)</span>
          <input type="number" step="0.1" value={s.textHeightCm} onChange={(e) => set("textHeightCm", parseFloat(e.target.value) || 23.9)} data-testid="text-height" />
        </label>
        {bool("showHeightGuide", "Show ⅓, ½ and the whole text height")}

        <div className="modal-buttons">
          <button className="text-btn" onClick={close}>
            Cancel
          </button>
          <button className="text-btn primary" data-testid="settings-save" onClick={() => void saveAndClose()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
