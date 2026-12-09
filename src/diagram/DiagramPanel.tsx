// The right-hand panel in a diagram: the diagram's sizes and grid, the
// selected cells' colour and size, the selected arrows' style (ends and line
// laid out as in quiver: start | line | end), labels and placement.
import { useRef, useState } from "react";
import { layoutOf } from "./labels";
import { saveSelectionToLibrary } from "../library";
import { FONT_SIZES, LINE_WIDTHS, type FontSize } from "../model/types";
import type { Scene } from "../model/types";
import { store, useStore } from "../store";
import { K, Seg, Swatches } from "../ui/StylePanel";
import { changeArrows, changeCells, deleteDiagSelection, editArrowLabel, newArrowStyle, setArrowStyle, setDiagram } from "./actions";
import { withFont, COLS_ACROSS, LABEL_SLOTS, NORMAL_SIZE, ROWS_DOWN, SIZE_PRESETS, colSepAt, rowSepAt, sizeStep, type DLine, type DTip, type DiagArrow, type DiagLabel, type Diagram, type LabelSlot } from "./model";

const FONT_GLYPH = (i: number) => <span style={{ fontFamily: "Georgia, serif", fontSize: [9, 10.5, 12, 13.5, 15, 17, 19.5][i] }}>A</span>;

export function DiagramPanel() {
  const d = useStore((s) => s.scene.diagram)!;
  const sel = useStore((s) => s.selection);
  useStore((s) => s.style); // redraw when the new-arrow style changes
  const ids = new Set(sel);
  const cells = d.cells.filter((c) => ids.has(c.id));
  const arrows = d.arrows.filter((a) => ids.has(a.id));
  const nothing = cells.length === 0 && arrows.length === 0;
  const st = arrows[0]?.style ?? newArrowStyle();
  return (
    <div data-testid="diagram-panel" className="diag-panel">
      {nothing && <div className="panel-title">Diagram</div>}
      {nothing && <DiagramSection d={d} />}

      {cells.length > 0 && (
        <section>
          <h4>Text colour</h4>
          <Swatches testid="cell-swatches" value={cells[0].color ?? "black"} onPick={(c) => changeCells((x) => ({ ...x, color: c && c !== "black" ? c : undefined }))} />
          <h4 style={{ marginTop: 10 }}>Size</h4>
          <Seg<FontSize> value={cells[0].font ?? d.font} testid="cell-font" onPick={(f) => changeCells((x) => ({ ...x, font: f === d.font ? undefined : f }))} options={FONT_SIZES.map((f, i) => ({ v: f, label: FONT_GLYPH(i), title: f || "\\normalsize" }))} />
          {cells.length === 1 && (
            <button className="text-btn" style={{ marginTop: 8 }} onClick={() => store.set({ editingLabel: "cell:" + cells[0].id })} data-testid="edit-cell">
              Edit <K k="↵" />
            </button>
          )}
        </section>
      )}

      {/* The arrow's own look; new arrows take the last look picked. */}
      {arrows.length > 0 && (
        <>
          <section>
            <h4>Stroke</h4>
            <Swatches testid="arrow-swatches" value={st.color} onPick={(c) => setArrowStyle({ color: c ?? "black" })} />
          </section>
          <section>
            <h4>Thickness</h4>
            <div className="widths">
              {LINE_WIDTHS.map((w, i) => (
                <button key={w.name} className={Math.abs(st.width - w.pt) < 1e-9 ? "active" : ""} title={`${w.name} (${w.pt}pt) — key ${i + 1}`} onClick={() => setArrowStyle({ width: w.pt })}>
                  <svg width="20" height="16"><line x1="2" x2="18" y1="8" y2="8" stroke="currentColor" strokeWidth={Math.max(0.6, w.pt * 2.2)} /></svg>
                  <K k={`${i + 1}`} />
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4>Arrow</h4>
            <ArrowGrid start={st.start} end={st.end} line={st.line} flip={!!st.hookFlip} />
          </section>
          <PlacementSection a={arrows[0]} />
        </>
      )}

      {arrows.length === 1 && <LabelsSection a={arrows[0]} />}

      {!nothing && (
        <section className="panel-actions">
          <button className="text-btn" onClick={saveSelectionToLibrary} title="Keep this in the library">
            Add to library
          </button>
          <button className="text-btn danger" onClick={deleteDiagSelection}>
            Delete <K k="⌫" />
          </button>
        </section>
      )}
    </div>
  );
}

/** Grid and sizes. Row sep, col sep and text size are sliders of a few
 *  steps with the normal size in the middle (a tick marks it). */
function DiagramSection({ d }: { d: Diagram }) {
  const tw = useStore((s) => s.settings.textWidthCm);
  const th = useStore((s) => s.settings.textHeightCm);
  const fi = Math.max(0, FONT_SIZES.indexOf(d.font));
  return (
    <section>
      <Seg<Diagram["lattice"]> value={d.lattice} testid="lattice" onPick={(lattice) => setDiagram({ lattice })} options={[
          { v: "square", label: "Square", title: "Square grid" },
          { v: "hex", label: "Hexagonal", title: "Hexagonal lattice" },
        ]} />
      <div className="sliders">
        <Slider label="Row sep" testid="row-sep" min={0} max={ROWS_DOWN.length - 1} step={1} mid={NORMAL_SIZE} value={sizeStep(d.rowSep, th, ROWS_DOWN)} onChange={(v) => ({ ...d, rowSep: rowSepAt(v, th) })} />
        <Slider label="Col sep" testid="col-sep" min={0} max={COLS_ACROSS.length - 1} step={1} mid={NORMAL_SIZE} value={sizeStep(d.colSep, tw, COLS_ACROSS)} onChange={(v) => ({ ...d, colSep: colSepAt(v, tw) })} />
        <Slider label="Text" testid="text-size" min={0} max={FONT_SIZES.length - 1} step={1} mid={FONT_SIZES.indexOf("")} value={fi} onChange={(v) => withFont(sliderBefore?.diagram ?? d, FONT_SIZES[Math.round(v)])} />
      </div>
      <div className="presets-row" data-testid="size-presets">
        {SIZE_PRESETS.map((p) => (
          <button key={p.name} className="text-btn" onClick={() => setDiagram({ ...withFont(d, p.font), colSep: colSepAt(p.step, tw), rowSep: rowSepAt(p.step, th) })} data-testid={"preset-" + p.name.toLowerCase()}>
            {p.name}
          </button>
        ))}
      </div>
    </section>
  );
}

let sliderBefore: Scene | null = null;

/** A slider that previews while dragged and makes one undo step. `onChange`
 *  gives the new diagram. `mid`: a tick under that step (the normal size). */
function Slider({ label, min, max, step, value, show, mid, onChange, testid }: { label: string; min: number; max: number; step: number; value: number; show?: string; mid?: number; onChange: (v: number) => Diagram; testid: string }) {
  const end = () => {
    const before = sliderBefore;
    sliderBefore = null;
    if (before && before !== store.get().scene) store.commit(store.get().scene, {}, before);
  };
  const input = (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      data-testid={testid}
      onChange={(e) => {
        if (!sliderBefore) sliderBefore = store.get().scene;
        store.preview({ ...store.get().scene, diagram: onChange(parseFloat(e.target.value)) });
        store.set({ dirty: true });
      }}
      onPointerUp={end}
      onKeyUp={end}
      onBlur={end}
    />
  );
  return (
    <label className={"slider-row" + (show === undefined ? " no-value" : "")}>
      <span className="slider-label">{label}</span>
      {mid === undefined ? input : (
        <span className="ticked">
          {input}
          {/* The thumb's centre runs from half a thumb in at each end. */}
          <i className="mid-tick" style={{ left: `calc(7px + (100% - 14px) * ${(mid - min) / (max - min)})` }} data-testid={testid + "-tick"} />
        </span>
      )}
      {show !== undefined && <span className="slider-value">{show}</span>}
    </label>
  );
}

/** An arrow's slider (position, offset, curve): the selected arrows. */
function ArrowSlider({ label, min, max, step, value, show, set, testid }: { label: string; min: number; max: number; step: number; value: number; show?: string; set: (a: DiagArrow, v: number) => DiagArrow; testid: string }) {
  return (
    <Slider
      label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      show={show ?? String(value)}
      testid={testid}
      onChange={(v) => {
        const d = store.get().scene.diagram!;
        const sel = new Set(store.get().selection);
        return { ...d, arrows: d.arrows.map((a) => (sel.has(a.id) ? set(a, v) : a)) };
      }}
    />
  );
}

function PlacementSection({ a }: { a: DiagArrow }) {
  return (
    <section>
      <div className="sliders">
        <ArrowSlider label="Offset" testid="arrow-offset" min={-5} max={5} step={1} value={a.offset} set={(x, v) => ({ ...x, offset: v })} />
        <ArrowSlider label="Curve" testid="arrow-curve" min={-5} max={5} step={1} value={a.curve} set={(x, v) => ({ ...x, curve: v })} />
        <LengthSlider a={a} />
      </div>
    </section>
  );
}

/** quiver's "length": the drawn part of the arrow, from–to (two handles). */
function LengthSlider({ a }: { a: DiagArrow }) {
  const ref = useRef<HTMLDivElement>(null);
  const one = (i: 0 | 1) => (
    <ArrowRange
      i={i}
      value={a.shorten[i]}
      set={(x, v) => {
        const s: [number, number] = [...x.shorten];
        s[i] = i === 0 ? Math.min(v, s[1] - 5) : Math.max(v, s[0] + 5);
        return { ...x, shorten: s };
      }}
    />
  );
  return (
    <label className="slider-row">
      <span className="slider-label">Length</span>
      <div className="dual-range" ref={ref}>
        {one(0)}
        {one(1)}
      </div>
      <span className="slider-value">
        {a.shorten[0]}–{a.shorten[1]}
      </span>
    </label>
  );
}

function ArrowRange({ i, value, set }: { i: 0 | 1; value: number; set: (a: DiagArrow, v: number) => DiagArrow }) {
  const end = () => {
    const before = sliderBefore;
    sliderBefore = null;
    if (before && before !== store.get().scene) store.commit(store.get().scene, {}, before);
  };
  return (
    <input
      type="range"
      min={0}
      max={100}
      step={1}
      value={value}
      data-testid={i ? "arrow-length-end" : "arrow-length-start"}
      onChange={(e) => {
        if (!sliderBefore) sliderBefore = store.get().scene;
        const d = store.get().scene.diagram!;
        const sel = new Set(store.get().selection);
        const v = parseFloat(e.target.value);
        store.preview({ ...store.get().scene, diagram: { ...d, arrows: d.arrows.map((a) => (sel.has(a.id) ? set(a, v) : a)) } });
        store.set({ dirty: true });
      }}
      onPointerUp={end}
      onKeyUp={end}
      onBlur={end}
    />
  );
}

/** The way an arrow runs on the page, in whole steps of 45° (0: right, 2: up, counterclockwise). */
export function arrowDirection(d: Diagram, a: DiagArrow): number {
  const L = layoutOf(d);
  const A = d.cells.find((c) => c.id === a.from);
  const B = d.cells.find((c) => c.id === a.to);
  if (!A || !B) return 0;
  const p = L.centre(A), q = L.centre(B);
  return (((Math.round(Math.atan2(q.y - p.y, q.x - p.x) / (Math.PI / 4)) % 8) + 8) % 8);
}

/** A line (one of four: horizontal, vertical, two diagonals) with a small head
 *  for its direction, and an outlined empty cell where the label goes:
 *  left of the arrow, on it, or right of it. */
export function SlotIcon({ slot, dir }: { slot: LabelSlot; dir: number }) {
  const th = (dir * Math.PI) / 4;
  // Screen coordinates (y down): along the arrow, and to its left.
  const t = { x: Math.cos(th), y: -Math.sin(th) };
  const l = { x: -Math.sin(th), y: -Math.cos(th) };
  const c = { x: 14, y: 11 };
  const R = 8.5;
  const a = { x: c.x - t.x * R, y: c.y - t.y * R };
  const b = { x: c.x + t.x * R, y: c.y + t.y * R };
  const off = slot === "mid" ? 0 : slot === "left" ? 1 : -1;
  const k = off * 7;
  const box = { x: c.x + l.x * k, y: c.y + l.y * k };
  const hd = (s: number) => ({ x: b.x - t.x * 3.2 + s * l.x * 2.4, y: b.y - t.y * 3.2 + s * l.y * 2.4 });
  const gap = slot === "mid" ? 3.6 : 0;
  const a2 = { x: c.x - t.x * gap, y: c.y - t.y * gap };
  const b2 = { x: c.x + t.x * gap, y: c.y + t.y * gap };
  return (
    <svg width="28" height="22" viewBox="0 0 28 22" data-testid={"slot-icon-" + slot} data-dir={dir}>
      <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${a.x} ${a.y}L${a2.x} ${a2.y}M${b2.x} ${b2.y}L${b.x} ${b.y}M${hd(1).x} ${hd(1).y}L${b.x} ${b.y}L${hd(-1).x} ${hd(-1).y}`} />
        <rect x={box.x - 3} y={box.y - 3} width="6" height="6" rx="1" strokeWidth="1" data-testid="slot-box" />
      </g>
    </svg>
  );
}

const SLOT_NAME: Record<LabelSlot, string> = { left: "Left", mid: "Middle", right: "Right" };

/** The label shown in the panel for each arrow (the last one clicked). */
const activeSlot = new Map<string, LabelSlot>();

/** Change one label of one arrow (one undo step). */
function changeLabel(a: DiagArrow, slot: LabelSlot, f: (l: DiagLabel) => DiagLabel) {
  changeArrows((x) => (x.id === a.id && x.labels[slot] ? { ...x, labels: { ...x.labels, [slot]: f(x.labels[slot]!) } } : x));
}

/** The arrow's labels, each its own thing: a row of chips (one per label,
 *  + for another), and the picked label's side, alignment, place along the
 *  arrow, colour and size. */
function LabelsSection({ a }: { a: DiagArrow }) {
  const editing = useStore((s) => s.editingLabel);
  const [, redraw] = useState(0);
  const have = LABEL_SLOTS.filter((s) => a.labels[s]);
  const m = editing && /^lab:(.+):(left|mid|right)$/.exec(editing);
  const editSlot = m && m[1] === a.id ? (m[2] as LabelSlot) : null;
  const pick = (slot: LabelSlot) => {
    activeSlot.set(a.id, slot);
    redraw((n) => n + 1);
  };
  let cur = editSlot ?? activeSlot.get(a.id) ?? null;
  if (!cur || (!a.labels[cur] && cur !== editSlot)) cur = have[0] ?? null;
  const l = cur ? a.labels[cur] : undefined;
  // Which way the arrow runs on the page (to the nearest 45°), for the side icons.
  const dgm = useStore((s) => s.scene.diagram);
  const dirOf = dgm ? arrowDirection(dgm, a) : 0;
  const free = (["left", "right", "mid"] as LabelSlot[]).find((s) => !a.labels[s]);
  const moveTo = (slot: LabelSlot) => {
    if (!cur || slot === cur) return;
    const from = cur;
    changeArrows((x) => {
      if (x.id !== a.id) return x;
      const labels = { ...x.labels };
      const other = labels[slot];
      labels[slot] = labels[from];
      if (other) labels[from] = other;
      else delete labels[from];
      return { ...x, labels };
    });
    activeSlot.set(a.id, slot);
    if (editSlot === from) store.set({ editingLabel: `lab:${a.id}:${slot}` });
  };
  return (
    <section data-testid="labels-section">
      <h4>Labels</h4>
      <div className="label-chips">
        {have.map((slot) => (
          <button key={slot} className={"label-chip" + (slot === cur ? " active" : "")} title={`${SLOT_NAME[slot]} label: click to write`} onClick={() => { pick(slot); editArrowLabel(a.id, slot); }} data-testid={"label-chip-" + slot}>
            <code>{a.labels[slot]!.text || " "}</code>
          </button>
        ))}
        {editSlot && !a.labels[editSlot] && (
          <span className="label-chip active new" data-testid={"label-chip-" + editSlot}>
            <code>…</code>
          </span>
        )}
        {free && !(editSlot && !a.labels[editSlot]) && (
          <button className="label-chip add" title="Add a label" onClick={() => { pick(free); editArrowLabel(a.id, free); }} data-testid="label-add">
            +
          </button>
        )}
      </div>
      {cur && l && (
        <div className="label-opts" data-testid="label-opts">
          <Seg<LabelSlot> value={cur} testid="label-side" onPick={moveTo} options={LABEL_SLOTS.map((s) => ({ v: s, label: <SlotIcon slot={s} dir={dirOf} />, title: s === "mid" ? "On the arrow" : `${SLOT_NAME[s]} of the arrow` }))} />
          <label className="check-row">
            <input type="checkbox" checked={!!l.along} onChange={(e) => changeLabel(a, cur!, (x) => ({ ...x, along: e.target.checked || undefined }))} data-testid="label-aligned" />
            <span>Aligned</span>
          </label>
          <div className="sliders">
            <ArrowSlider label="Position" testid="label-pos" min={0} max={100} step={1} value={l.pos ?? a.pos} set={(x, v) => (x.id === a.id && x.labels[cur!] ? { ...x, labels: { ...x.labels, [cur!]: { ...x.labels[cur!]!, pos: v } } } : x)} />
          </div>
          <h4>Colour</h4>
          <Swatches testid="label-swatches" value={l.color ?? a.style.color} onPick={(c) => changeLabel(a, cur!, (x) => ({ ...x, color: c && c !== a.style.color ? c : undefined }))} />
          <h4 style={{ marginTop: 10 }}>Size</h4>
          <Seg<number> value={l.size ?? 0} testid="label-size" onPick={(v) => changeLabel(a, cur!, (x) => ({ ...x, size: v ? (v as -1 | 1) : undefined }))} options={[
              { v: -1, label: <span style={{ fontFamily: "Georgia, serif", fontSize: 9 }}>A</span>, title: "\\scriptscriptstyle" },
              { v: 0, label: <span style={{ fontFamily: "Georgia, serif", fontSize: 11.5 }}>A</span>, title: "\\scriptstyle (tikz-cd's)" },
              { v: 1, label: <span style={{ fontFamily: "Georgia, serif", fontSize: 15 }}>A</span>, title: "\\textstyle" },
            ]} />
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- ends and line

const TIPS: { v: DTip; title: string }[] = [
  { v: "none", title: "Nothing" },
  { v: "arrow", title: "An arrowhead" },
  { v: "twohead", title: "Two heads (onto)" },
  { v: "hook", title: "A hook (into)" },
  { v: "bar", title: "A flat end (maps to)" },
];

const LINES: { v: DLine; title: string; k?: string }[] = [
  { v: "solid", title: "Solid (_)" },
  { v: "dashed", title: "Dashed (-)" },
  { v: "dotted", title: "Dotted (.)" },
  { v: "squiggly", title: "Squiggly" },
  { v: "double", title: "Double (⇒)" },
];

/** quiver's layout: start tips | line | end tips. */
function ArrowGrid({ start, end, line, flip }: { start: DTip; end: DTip; line: DLine; flip: boolean }) {
  // Clicking the hook again flips it (its dot stays, as the sign that it still does something).
  const pick = (which: "start" | "end", v: DTip) => (v === "hook" && (which === "start" ? start : end) === "hook" ? setArrowStyle({ hookFlip: !flip || undefined }) : setArrowStyle({ [which]: v }));
  return (
    <div className="arrow-grid" data-testid="arrow-grid">
      <div className="col">
        {TIPS.map((t) => (
          <button key={t.v} className={(start === t.v ? "active" : "") + (start === t.v && t.v === "hook" ? " again" : "")} title={`Start: ${t.title.toLowerCase()}`} onClick={() => pick("start", t.v)} data-testid={"dstart-" + t.v}>
            <TipIcon kind={t.v} dir={-1} flip={flip} />
          </button>
        ))}
      </div>
      <div className="col mid">
        {LINES.map((l) => (
          <button key={l.v} className={line === l.v ? "active" : ""} title={l.title} onClick={() => setArrowStyle({ line: l.v })} data-testid={"dline-" + l.v}>
            <LineIcon line={l.v} />
          </button>
        ))}
      </div>
      <div className="col">
        {TIPS.map((t) => (
          <button key={t.v} className={(end === t.v ? "active" : "") + (end === t.v && t.v === "hook" ? " again" : "")} title={`End: ${t.title.toLowerCase()}`} onClick={() => pick("end", t.v)} data-testid={"dend-" + t.v}>
            <TipIcon kind={t.v} dir={1} flip={flip} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Just the tip, no line: pointing right (dir 1, an end) or left (a start). */
export function TipIcon({ kind, dir, flip }: { kind: DTip | "dot"; dir: 1 | -1; flip?: boolean }) {
  const g = (d: string) => <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />;
  const head = (x: number) => g(`M${x - 4} 3.5Q${x - 1.2} 6.4 ${x} 8Q${x - 1.2} 9.6 ${x - 4} 12.5`);
  let body: React.ReactNode = null;
  if (kind === "none") body = <circle cx="10" cy="8" r="0.9" fill="currentColor" opacity="0.35" />;
  if (kind === "arrow") body = head(12);
  if (kind === "twohead") body = <>{head(10)}{head(14)}</>;
  if (kind === "bar") body = g("M10 3v10");
  // The hook bulges out past the line end (right for an end), curling up (down when flipped).
  if (kind === "hook") body = flip ? g("M8 5C12.5 5 12.5 11 8 11") : g("M8 11C12.5 11 12.5 5 8 5");
  if (kind === "dot") body = <circle cx="10" cy="8" r="2.4" fill="currentColor" />;
  return (
    <svg width="20" height="16" viewBox="0 0 20 16">
      <g transform={dir === -1 ? "translate(20,0) scale(-1,1)" : undefined}>{body}</g>
    </svg>
  );
}

function LineIcon({ line }: { line: DLine }) {
  const y = 8;
  if (line === "squiggly") return <svg width="44" height="16"><path d="M3 8q2-4 4 0t4 0 4 0 4 0 4 0 4 0 4 0 4 0 4 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>;
  if (line === "double") return <svg width="44" height="16"><path d="M3 6.2h38M3 9.8h38" stroke="currentColor" strokeWidth="1.2" /></svg>;
  const dash = line === "dashed" ? "5 4" : line === "dotted" ? "1.2 3.5" : undefined;
  return (
    <svg width="44" height="16">
      <line x1="3" x2="41" y1={y} y2={y} stroke="currentColor" strokeWidth="1.4" strokeDasharray={dash} strokeLinecap={line === "dotted" ? "round" : undefined} />
    </svg>
  );
}
