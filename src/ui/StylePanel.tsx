import { applyProps, applyStyle, deleteSelection, setLabelPosition, setPointLook, groupSelection, saveSettings, smartLabel, toggleHidden, ungroupSelection } from "../actions";
import { ColorPicker } from "./ColorPicker";
import { followRef } from "../smartLabels";
import { geomBox } from "../model/geometry";
import { toChain } from "../model/trim";
import { saveSelectionToLibrary } from "../library";
import { useState } from "react";
import { hasPathText, FONT_SIZES, LINE_WIDTHS, PATTERNS, endKind, type Anchor, type Dash, type Obj, type Pattern, type Style, type TipKind } from "../model/types";
import { WAVES } from "../model/wave";
import { withSides } from "../model/ticks";
import { componentAt, componentPieces, components, componentStyles, piecesSvgD } from "../model/parts";
import { PALETTE, TINTS, isCustomColor, splitTint, xcolorCss } from "../model/xcolor";
import { askText, store, useStore, type PointLook } from "../store";
import { POINT_LOOKS } from "./Toolbar";
import { DiagramPanel, TipIcon } from "../diagram/DiagramPanel";

const withTint = (base: string, tint: number) => (tint >= 100 || isCustomColor(base) ? base : `${base}!${tint}`);

const GRID: Anchor[] = ["north west", "north", "north east", "west", "center", "east", "south west", "south", "south east"];

/** Where a label sits around what it labels: a 3×3 grid (the middle is on
 *  top of it), or Auto (the best spot clear of lines). */
function LabelPosition({ at }: { at: Anchor | "custom" | null }) {
  return (
    <div className="label-position">
      <div className="pos-grid" data-testid="label-pos">
        {GRID.map((a) => (
          <button key={a} className={at === a ? "active" : ""} title={a === "center" ? "On top of it" : `To the ${a}`} onClick={() => setLabelPosition(a)} data-testid={`label-pos-${a.replace(" ", "-")}`}>
            <span />
          </button>
        ))}
      </div>
      <div className="pos-side">
        <button className={"text-btn" + (at === null ? " active" : "")} title="The best spot near it, clear of lines" onClick={() => setLabelPosition(null)} data-testid="label-pos-auto">
          Auto
        </button>
        <span className="muted small">{at === "custom" ? "Placed by hand" : at === null ? "Finds a clear spot" : ""}</span>
      </div>
    </div>
  );
}

/** A shortcut written on a button (when Settings shows them). */
export function K({ k }: { k: string }) {
  const show = useStore((s) => s.settings.showKeys && s.settings.showStyleKeys);
  return show ? <span className="pkey">{k}</span> : null;
}

/** Stroke colours, in the order the user asked for: row one ends with the colour picker. */
export const STROKE_ROW1 = ["black", "darkgray", "lightgray", "brown", "white"];
export const STROKE_ROW2 = ["red", "orange", "yellow!70!black", "green!60!black", "blue", "violet"];
const STROKE_NAMES: Record<string, string> = { darkgray: "dark grey", lightgray: "light grey", "yellow!70!black": "dark yellow", "green!60!black": "green", violet: "purple" };

export function Swatches({ value, onPick, allowNone, testid, stroke }: { value: string | null; onPick: (c: string | null) => void; allowNone?: boolean; testid: string; stroke?: boolean }) {
  const [picking, setPicking] = useState(false);
  const settings = useStore((s) => s.settings);
  const custom = settings.customColors ?? [];
  const pickCustom = (c: string) => {
    setPicking(false);
    void saveSettings({ ...store.get().settings, customColors: [c, ...custom.filter((x) => x !== c)].slice(0, 10) });
    onPick(c);
  };
  const none = allowNone && (
    <button className={"swatch none" + (value === null ? " active" : "")} title="None" onClick={() => onPick(null)}>
      <svg width="18" height="18"><path d="M3 15L15 3" stroke="#d33" strokeWidth="1.5" /></svg>
    </button>
  );
  const one = (c: string) => (
    <button key={c} className={"swatch" + (value === c ? " active" : "")} title={stroke ? STROKE_NAMES[c] ?? c : c} onClick={() => onPick(c)}>
      <span style={{ background: xcolorCss(c) }} className={c === "white" ? "white" : undefined} />
    </button>
  );
  const customs = custom.map((c) => (
    <button key={c} className={"swatch" + (value === c ? " active" : "")} title="Your colour (right-click to remove)" onClick={() => onPick(c)} onContextMenu={(e) => {
      e.preventDefault();
      void saveSettings({ ...store.get().settings, customColors: custom.filter((x) => x !== c) });
    }}>
      <span style={{ background: xcolorCss(c) }} />
    </button>
  ));
  const more = (
    <button className="swatch more" title="Pick any colour" onClick={() => setPicking(!picking)} data-testid={testid + "-more"}>
      <span />
    </button>
  );
  return (
    <div className={"swatches" + (stroke ? " six" : "")} data-testid={testid}>
      {stroke ? (
        <>
          {STROKE_ROW1.map(one)}
          {more}
          {STROKE_ROW2.map(one)}
          {none}
          {customs}
        </>
      ) : (
        <>
          {none}
          {PALETTE.map(one)}
          {customs}
          {more}
        </>
      )}
      {picking && <ColorPicker initial={value} onPick={pickCustom} onClose={() => setPicking(false)} />}
    </div>
  );
}

export function Seg<T extends string | number | boolean>({ options, value, onPick, testid }: { options: { v: T; label: React.ReactNode; title?: string; k?: string }[]; value: T | undefined; onPick: (v: T) => void; testid?: string }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={String(o.v)} title={o.title} className={value === o.v ? "active" : ""} onClick={() => onPick(o.v)} data-testid={testid ? `${testid}-${o.v}` : undefined}>
          {o.label}
          {o.k && <K k={o.k} />}
        </button>
      ))}
    </div>
  );
}

/** The pieces of an object (between its crossings with other objects), or
 *  null when it has fewer than two. */
function piecesOf(o: Obj, objects: Obj[]) {
  if (o.type !== "path" && o.type !== "curve" && o.type !== "ellipse") return null;
  const { chain, comps } = components(o, objects);
  if (!chain || comps.length < 2) return null;
  const n = chain.pieces.length;
  const names = comps.map((_, k) => `${k + 1}`);
  const styles = componentStyles(o, comps, n);
  const index = (at: number) => componentAt(comps, at, n);
  return {
    list: comps.map((c, k) => ({ at: c.mid % n, name: names[k], style: styles[k] })),
    index,
    nameAt: (at: number) => `piece ${names[index(at)] ?? ""}`,
    styleAt: (at: number) => styles[index(at)] ?? o.style,
  };
}

let piecesOpen = false;

/** The whole object in grey with one piece drawn in its own style. */
function PieceThumb({ id, at, style }: { id: string; at: number; style: Style }) {
  const objects = useStore((s) => s.scene.objects);
  const o = objects.find((x) => x.id === id);
  const chain = o ? toChain(o) : null;
  const b = o ? geomBox(o) : null;
  if (!o || !chain || !b) return null;
  const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY, 0.2) * 0.12;
  const w = b.maxX - b.minX + 2 * pad;
  const h = b.maxY - b.minY + 2 * pad;
  const piece = piecesSvgD(componentPieces(o, objects, at));
  const col = style.stroke && style.stroke !== "white" ? xcolorCss(style.stroke) : "#2f6fed";
  return (
    <svg width="46" height="34" viewBox={`${b.minX - pad} ${-(b.maxY + pad)} ${w} ${h}`} preserveAspectRatio="xMidYMid meet">
      <g transform="scale(1,-1)">
        <path d={piecesSvgD(chain.pieces)} fill="none" stroke="#c8ccd4" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        <path d={piece} fill="none" stroke={col} strokeWidth={2.4} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeDasharray={style.dash === "dashed" ? "4 3" : style.dash === "dotted" ? "1 3" : undefined} />
      </g>
    </svg>
  );
}

/** A small, collapsible list of the object's pieces. Picking some makes the
 *  stroke settings below apply to just those. */
function PiecesSection({ id, pieces, picked }: { id: string; pieces: NonNullable<ReturnType<typeof piecesOf>>; picked: number[] }) {
  const [open, setOpen] = useState(piecesOpen);
  const pickedIdx = new Set(picked.map(pieces.index));
  const toggle = (at: number) => {
    const k = pieces.index(at);
    const next = pickedIdx.has(k) ? picked.filter((a) => pieces.index(a) !== k) : [...picked, at];
    store.set({ pieceSel: next.length ? { id, ats: next } : null });
  };
  return (
    <section className="pieces">
      <button
        className="pieces-head"
        onClick={() => {
          piecesOpen = !open;
          setOpen(!open);
          if (open) store.set({ pieceSel: null, pieceHover: null });
        }}
        data-testid="pieces-toggle"
        title="The pieces between where other lines cross this one. Pick some to style just them."
      >
        <span className={"caret" + (open ? " open" : "")}>▸</span> Split into {pieces.list.length} pieces
      </button>
      {open && (
        <div className="piece-list" onMouseLeave={() => store.set({ pieceHover: null })}>
          {pieces.list.map((p, k) => (
            <button
              key={k}
              className={"piece" + (pickedIdx.has(k) ? " active" : "")}
              onClick={() => toggle(p.at)}
              onMouseEnter={() => store.set({ pieceHover: { id, at: p.at } })}
              data-testid="piece"
            >
              <PieceThumb id={id} at={p.at} style={p.style} />
              <span className="piece-name">{p.name}</span>
            </button>
          ))}
          {picked.length > 0 && (
            <button className="piece clear" onClick={() => store.set({ pieceSel: null })} title="Style the whole object again">
              whole
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function StylePanel() {
  const diag = useStore((s) => !!s.scene.diagram);
  return diag ? <DiagramPanel /> : <FigurePanel />;
}

function FigurePanel() {
  const sel = useStore((s) => s.selection);
  const scene = useStore((s) => s.scene);
  const current = useStore((s) => s.style);
  const tool = useStore((s) => s.tool);
  const objs = scene.objects.filter((o) => sel.includes(o.id));
  const pieceSel = useStore((s) => s.pieceSel);
  const pieces = objs.length === 1 ? piecesOf(objs[0], scene.objects) : null;
  const picked = pieces && pieceSel?.id === objs[0].id ? pieceSel.ats : [];
  const pieceMode = picked.length > 0;
  // Show the style of the first selected object (or of the first picked
  // piece), or the style for new objects.
  const st: Style = pieceMode ? pieces!.styleAt(picked[0]) : (objs[0]?.style ?? current);
  const types = new Set(objs.map((o) => o.type));
  const onlyLabels = objs.length > 0 && [...types].every((t) => t === "label");
  const onlyPoints = objs.length > 0 && [...types].every((t) => t === "point");
  const hasLine = objs.length === 0 || objs.some((o) => (o.type === "path" || o.type === "curve" || o.type === "ellipse") && o.style.stroke);
  const hasOpen = objs.length === 0 || objs.some((o) => (o.type === "path" || o.type === "curve") && !o.closed);
  const hasFillable = objs.length === 0 || objs.some((o) => ((o.type === "path" || o.type === "curve") && (o.closed || !!o.style.fill)) || o.type === "ellipse");
  const labels = objs.filter((o): o is Extract<Obj, { type: "label" }> => o.type === "label");
  const points = objs.filter((o): o is Extract<Obj, { type: "point" }> => o.type === "point");
  const regulars = objs.filter((o): o is Extract<Obj, { type: "path" }> => o.type === "path" && !!o.regular);
  const ngonSides = useStore((s) => s.ngonSides);
  const pointLook = useStore((s) => s.pointLook);
  const [fillBase, fillTint] = splitTint(st.fill);
  const curves = objs.filter((o) => o.type === "curve").length;
  const showControls = useStore((s) => s.showControls);
  const editingCurve = useStore((s) => !!s.pointEdit && s.scene.objects.some((o) => o.id === s.pointEdit && o.type === "curve"));

  return (
    <div data-testid="style-panel">
      <div className="panel-title">
        {objs.length === 0 ? "New objects" : objs.length === 1 ? objTitle(objs[0]) : `${objs.length} objects`}
        {pieceMode && <span className="muted"> · {picked.length === 1 ? pieces!.nameAt(picked[0]) : `${picked.length} pieces`}</span>}
      </div>

      {pieces && <PiecesSection id={objs[0].id} pieces={pieces} picked={picked} />}

      <section>
        <h4>{onlyLabels ? "Text colour" : onlyPoints ? "Colour" : "Stroke"}</h4>
        <Swatches stroke testid="stroke-swatches" value={st.stroke} allowNone={!onlyLabels && !onlyPoints} onPick={(c) => applyStyle({ stroke: c })} />
      </section>

      {!onlyLabels && !onlyPoints && (
        <>
          <section>
            <h4>Thickness</h4>
            <div className="widths">
              {LINE_WIDTHS.map((w, i) => (
                <button key={w.name} className={Math.abs(st.width - w.pt) < 1e-9 ? "active" : ""} title={`${w.name} (${w.pt}pt) — key ${i + 1}`} onClick={() => applyStyle({ width: w.pt })}>
                  <svg width="20" height="16"><line x1="2" x2="18" y1="8" y2="8" stroke="currentColor" strokeWidth={Math.max(0.6, w.pt * 2.2)} /></svg>
                  <K k={`${i + 1}`} />
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4>Line</h4>
            <LinePatterns st={st} waves={hasLine && !pieceMode && !objs.every((o) => o.style.wave === "brace")} />
          </section>
        </>
      )}

      {hasFillable && !onlyLabels && !onlyPoints && !pieceMode && (
        <section>
          <h4>Fill</h4>
          <Swatches testid="fill-swatches" value={fillBase} allowNone onPick={(c) => applyStyle({ fill: c ? withTint(c, fillBase ? fillTint : 15) : null })} />
          {fillBase && (
            <Seg value={fillTint} onPick={(t) => applyStyle({ fill: withTint(fillBase, t) })} options={TINTS.map((t) => ({ v: t, label: `${t}%`, title: st.pattern ? `Hatching density ${t}% (lighter is sparser)` : `${fillBase}!${t}` }))} />
          )}
          <div className="patterns" data-testid="fill-patterns">
            {[{ p: null as Pattern | null, name: "Solid" }, ...PATTERNS].map(({ p, name }) => (
              <button
                key={name}
                className={(st.pattern ?? null) === p ? "active" : ""}
                title={p ? `${name} (TikZ pattern ${p})` : "Solid fill"}
                data-testid={"pattern-" + (p ?? "solid").replace(/ /g, "-")}
                onClick={() => applyStyle({ pattern: p, fill: st.fill ?? (p ? "black" : null) })}
              >
                <PatternIcon p={p} />
              </button>
            ))}
          </div>
          {fillBase && (
            <label className="check-row" title="Half see-through (TikZ fill opacity=0.5): overlapping shapes show both colours">
              <input type="checkbox" checked={(st.opacity ?? 1) < 1} onChange={(e) => applyStyle({ opacity: e.target.checked ? 0.5 : undefined })} data-testid="see-through" />
              <span>See-through</span>
            </label>
          )}
        </section>
      )}

      {hasLine && !onlyLabels && !onlyPoints && (!pieceMode || objs[0].type === "path") && (
        <section>
          <h4>Arrows</h4>
          {hasOpen && !pieceMode && <EndsGrid st={st} />}
          <Seg
            value={st.midTip ? undefined : (st.mid ?? 0)}
            onPick={(mid) => applyStyle({ mid: mid || undefined, midTip: undefined })}
            options={[
              { v: 0, label: <ArrowIcon />, title: "Nothing in the middle" },
              { v: 1, label: <ArrowIcon mid={1} />, title: "One arrow in the middle (of each straight edge)" },
              { v: 2, label: <ArrowIcon mid={2} />, title: "Two in the middle" },
              { v: -1, label: <ArrowIcon mid={-1} />, title: "One in the middle, pointing back" },
              { v: -2, label: <ArrowIcon mid={-2} />, title: "Two in the middle, pointing back" },
            ]}
            testid="mid"
          />
          {!pieceMode && (
            <Seg
              value={st.midTip ? `${st.midTip}${Math.abs(st.mid ?? 1)}` : undefined}
              onPick={(v) => applyStyle({ midTip: v.startsWith("bar") ? "bar" : "dot", mid: Number(v.slice(-1)) })}
              options={[
                { v: "bar1", label: <ArrowIcon mid={1} kind="bar" />, title: "A bar in the middle" },
                { v: "bar2", label: <ArrowIcon mid={2} kind="bar" />, title: "Two bars in the middle" },
                { v: "dot1", label: <ArrowIcon mid={1} kind="dot" />, title: "A dot in the middle" },
                { v: "dot2", label: <ArrowIcon mid={2} kind="dot" />, title: "Two dots in the middle" },
              ]}
              testid="midtip"
            />
          )}
        </section>
      )}

      {((objs.length === 0 && tool === "ngon") || regulars.length > 0) && (
        <section>
          <h4>Sides</h4>
          <Sides n={regulars.length ? regulars[0].pts.length : ngonSides} />
        </section>
      )}

      {(points.length > 0 || (objs.length === 0 && tool === "point")) && (
        <section>
          <h4>Look</h4>
          <Seg<PointLook>
            value={points.length ? (points[0].look !== "tick" ? "dot" : points[0].across ? "normal" : (points[0].angle ?? 90) === 0 ? "htick" : "vtick") : pointLook}
            testid="point-look"
            onPick={setPointLook}
            options={POINT_LOOKS.map((x) => ({ v: x.look, label: x.icon, title: x.label }))}
          />
        </section>
      )}

      {points.length > 0 && (
        <section>
          <h4>{points.every((p) => p.look === "tick") ? "Dash size" : "Dot size"}</h4>
          <Seg value={points[0].size} onPick={(size) => applyProps({ size } as Partial<Obj>, (o) => o.type === "point")} options={[1, 1.5, 2, 3].map((v) => ({ v, label: `${v}pt` }))} />
        </section>
      )}

      {labels.length > 0 && (
        <section>
          <h4>Size</h4>
          <Seg
            value={labels[0].font}
            onPick={(font) => {
              store.set({ labelFont: font });
              applyProps({ font } as Partial<Obj>, (o) => o.type === "label");
            }}
            options={FONT_SIZES.map((f, i) => ({
              v: f,
              label: <span style={{ fontFamily: "Georgia, serif", fontSize: [9, 10.5, 12, 13.5, 15, 17, 19.5][i] }}>A</span>,
              title: f || "\\normalsize (the document's size)",
            }))}
          />
          <label className="check-row" title="A white box behind the text (TikZ fill=white), so it can sit on a line">
            <input type="checkbox" checked={labels.every((l) => l.bg)} onChange={(e) => applyProps({ bg: e.target.checked || undefined } as Partial<Obj>, (o) => o.type === "label")} data-testid="label-bg" />
            <span>White background</span>
          </label>
        </section>
      )}

      {labels.length === 1 && labels[0].follow && (
        <section>
          <h4>Follows</h4>
          <label className="check-row" title="When what it labels moves, the label goes with it">
            <input
              type="checkbox"
              checked={!labels[0].follow.off}
              onChange={(e) => {
                // Back on: from where things are now (no jump).
                const f = labels[0].follow!;
                const ref = followRef(scene.objects.filter((x) => f.ids.includes(x.id))) ?? f.ref;
                applyProps({ follow: { ...f, off: !e.target.checked, ref } } as Partial<Obj>, (o) => o.type === "label");
              }}
              data-testid="label-follow"
            />
            <span>Moves with its object</span>
          </label>
          <label className="check-row" title="When it moves, find a spot again that doesn't cross any lines">
            <input
              type="checkbox"
              checked={labels[0].follow.avoid}
              disabled={!!labels[0].follow.off}
              onChange={(e) => applyProps({ follow: { ...labels[0].follow!, avoid: e.target.checked } } as Partial<Obj>, (o) => o.type === "label")}
              data-testid="label-avoid"
            />
            <span>Keeps clear of lines</span>
          </label>
          <LabelPosition at={labels[0].follow.custom ? "custom" : (labels[0].follow.at ?? null)} />
        </section>
      )}

      {objs.length === 1 && (objs[0].type === "curve" || objs[0].type === "path") && !objs[0].closed && <CurveText o={objs[0]} />}

      {curves > 0 && (
        <section>
          <label className="check-row" title="Show the anchors and handles of the selected curves">
            <input
              type="checkbox"
              checked={showControls || editingCurve}
              onChange={(e) => {
                // On: the same as double-clicking the curve (one curve) — edit its points.
                const sel = store.selected().filter((o) => o.type === "curve");
                const on = e.target.checked;
                store.set({ showControls: on, pointEdit: on && sel.length === 1 ? sel[0].id : null, activeNode: null });
              }}
              data-testid="show-controls"
            />
            <span>Control points</span>
          </label>
        </section>
      )}

      <Presets current={st} />

      {tool === "sketch" && objs.length === 0 && <SketchOptions />}

      {objs.length > 0 && (
        <section>
          <label className="check-row" title={objs.length === 1 && hasPathText(objs[0]) ? "Hide the line; the text along it stays" : "Hidden objects aren't in the TikZ; they show faintly here"}>
            <input type="checkbox" checked={objs.every((o) => o.hidden)} onChange={toggleHidden} data-testid="hide-toggle" />
            <span>{objs.length === 1 && hasPathText(objs[0]) ? "Hide the line" : "Hidden"}</span>
            <K k="⇧⌘H" />
          </label>
          {objs.length > 1 && !objs.every((o) => o.group && o.group === objs[0].group) && (
            <button className="text-btn" onClick={groupSelection} data-testid="group-btn">
              Group <K k="⌘G" />
            </button>
          )}
          {objs.some((o) => o.group) && (
            <button className="text-btn" onClick={ungroupSelection} data-testid="ungroup-btn">
              Ungroup <K k="⇧⌘G" />
            </button>
          )}
        </section>
      )}

      {objs.length > 0 && (
        <section className="panel-actions">
          {!onlyLabels && (
            <button className="text-btn" onClick={smartLabel} title="Add a label next to this (⇧T)" data-testid="smart-label">
              Label <K k="⇧T" />
            </button>
          )}
          <button className="text-btn" onClick={saveSelectionToLibrary} title="Keep this in the figure library">
            Add to library
          </button>
          <button className="text-btn danger" onClick={deleteSelection}>
            Delete <K k="⌫" />
          </button>
        </section>
      )}
    </div>
  );
}

/** Text written along a curve (TikZ's "text along path"). The line is drawn
 *  too unless it's hidden. */
function CurveText({ o }: { o: Extract<Obj, { type: "curve" | "path" }> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? o.text ?? "";
  const commit = () => {
    if (draft === null) return;
    const text = draft.trim() ? draft : undefined;
    setDraft(null);
    if (text !== o.text) applyProps({ text } as Partial<Obj>, (x) => x.id === o.id);
  };
  return (
    <section className="text-row">
      <h4>Text along the {o.type === "path" ? "line" : "curve"}</h4>
      <input
        value={value}
        placeholder={o.type === "path" ? "Write along the line…" : "Write along the curve…"}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "Escape") {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
        spellCheck={false}
        data-testid="curve-text"
      />
      {o.text && (
        <Seg
          value={o.textFont ?? ""}
          onPick={(textFont) => applyProps({ textFont } as Partial<Obj>, (x) => x.id === o.id)}
          options={FONT_SIZES.map((f, i) => ({ v: f, label: <span style={{ fontFamily: "Georgia, serif", fontSize: [9, 10.5, 12, 13.5, 15, 17, 19.5][i] }}>A</span>, title: f || "\\normalsize" }))}
        />
      )}
    </section>
  );
}

function Presets({ current }: { current: Style }) {
  const settings = useStore((s) => s.settings);
  const presets = settings.presets ?? [];
  const add = async () => {
    const name = await askText("Save style as a preset", { placeholder: "e.g. thick dashed blue", ok: "Save", label: `It gets the key ⌥${presets.length + 1}.` });
    if (!name) return;
    await saveSettings({ ...settings, presets: [...presets, { name, style: { ...current } }] });
  };
  const remove = (i: number) => saveSettings({ ...settings, presets: presets.filter((_, j) => j !== i) });
  return (
    <section>
      <h4>Presets</h4>
      <div className="presets">
        {presets.map((p, i) => (
          <span key={i} className="preset" title={i < 9 ? `⌥${i + 1}` : undefined}>
            <button onClick={() => applyStyle(p.style)}>
              <svg width="18" height="10">
                <line x1="1" x2="17" y1="5" y2="5" stroke={xcolorCss(p.style.stroke ?? "black")} strokeWidth={Math.max(1, (p.style.width ?? 0.4) * 2)} strokeDasharray={p.style.dash === "dashed" ? "4 3" : p.style.dash === "dotted" ? "1 2" : undefined} />
              </svg>
              {p.name}
              {i < 9 && <K k={`⌥${i + 1}`} />}
            </button>
            <button className="x" title="Remove preset" onClick={() => remove(i)}>
              ×
            </button>
          </span>
        ))}
        {presets.length < 9 && (
          <button className="preset-add" title="Save this style as a preset" onClick={add} data-testid="preset-add">
            +
          </button>
        )}
      </div>
    </section>
  );
}

function SketchOptions() {
  const settings = useStore((s) => s.settings);
  return (
    <section data-testid="sketch-options">
      <h4>Sketch</h4>
      <label className="slider-row" title="How far the clean curve may stray from your stroke">
        <span className="muted small">Exact</span>
        <input type="range" min={1} max={12} step={0.5} value={settings.sketchSmoothing} onChange={(e) => saveSettings({ ...settings, sketchSmoothing: parseFloat(e.target.value) })} />
        <span className="muted small">Smooth</span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.recognizeShapes} onChange={(e) => saveSettings({ ...settings, recognizeShapes: e.target.checked })} />
        <span>Recognise shapes</span>
      </label>
    </section>
  );
}

const NGON_NAMES: Record<number, string> = { 3: "triangle", 4: "square", 5: "pentagon", 6: "hexagon", 7: "heptagon", 8: "octagon", 9: "nonagon", 10: "decagon", 12: "dodecagon" };

/** Sides of a regular polygon: the selected ones (redrawn with that many,
 *  same middle, size and turn) or the next one drawn. */
function Sides({ n }: { n: number }) {
  const set = (k: number) => {
    const m = Math.max(3, Math.min(24, k));
    store.set({ ngonSides: m });
    const sel = store.selected().filter((o) => o.type === "path" && o.regular) as Extract<Obj, { type: "path" }>[];
    if (sel.length) store.commit(store.withReplaced(sel.map((o) => withSides(o, m))));
  };
  return (
    <div className="sides">
      <button className="text-btn" onClick={() => set(n - 1)} disabled={n <= 3} data-testid="sides-less">−</button>
      <span className="sides-n" data-testid="sides">{n}</span>
      <button className="text-btn" onClick={() => set(n + 1)} disabled={n >= 24} data-testid="sides-more">+</button>
      <div className="seg sides-quick">
        {[3, 4, 5, 6, 8].map((k) => (
          <button key={k} className={k === n ? "active" : ""} onClick={() => set(k)} data-testid={`sides-${k}`}>{k}</button>
        ))}
      </div>
    </div>
  );
}

function objTitle(o: Obj): string {
  if ((o.type === "path" || o.type === "curve") && o.fillOf) return "Fill";
  switch (o.type) {
    case "path":
      if (o.regular && o.closed) return `Regular ${NGON_NAMES[o.pts.length] ?? `${o.pts.length}-gon`}`;
      return o.closed ? (o.pts.length === 4 ? "Quadrilateral" : o.pts.length === 3 ? "Triangle" : "Polygon") : o.pts.length === 2 ? "Line" : "Polyline";
    case "curve":
      return o.closed ? "Closed curve" : "Curve";
    case "ellipse":
      return Math.abs(o.rx - o.ry) < 1e-9 ? "Circle" : "Ellipse";
    case "point":
      return "Point";
    case "label":
      return "Label";
  }
}

/** A small swatch of a fill pattern. */
function PatternIcon({ p }: { p: Pattern | null }) {
  const L = (d: string) => <path d={d} stroke="currentColor" strokeWidth="1" />;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18">
      <rect x="1" y="1" width="16" height="16" rx="2" fill={p ? "none" : "currentColor"} fillOpacity={0.35} stroke="currentColor" strokeWidth="1" />
      {p === "north east lines" && L("M1 9L9 1M1 17L17 1M9 17L17 9")}
      {p === "north west lines" && L("M9 1L17 9M1 1L17 17M1 9L9 17")}
      {p === "horizontal lines" && L("M1 5H17M1 9H17M1 13H17")}
      {p === "vertical lines" && L("M5 1V17M9 1V17M13 1V17")}
      {p === "crosshatch" && L("M1 6H17M1 12H17M6 1V17M12 1V17")}
      {p === "dots" && [5, 9, 13].flatMap((x) => [5, 9, 13].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill="currentColor" />))}
    </svg>
  );
}

/** A short line with arrowheads at its ends or in its middle (n heads,
 *  negative pointing back). */
function ArrowIcon({ start, end, mid, kind = "arrow" }: { start?: boolean; end?: boolean; mid?: number; kind?: TipKind }) {
  const head = (x: number, dir: 1 | -1, key: string | number) =>
    kind === "bar" ? (
      <path key={key} d={`M${x} 1.5V8.5`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    ) : kind === "dot" ? (
      <circle key={key} cx={x - 0.5 * dir} cy="5" r="1.9" fill="currentColor" />
    ) : (
      <path key={key} d={`M${x - 3.5 * dir} 2L${x} 5L${x - 3.5 * dir} 8`} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    );
  const n = Math.abs(mid ?? 0);
  const dir = (mid ?? 0) < 0 ? -1 : 1;
  const heads = Array.from({ length: n }, (_, k) => head(15 + dir * 2 + (k - (n - 1) / 2) * 4 * dir, dir as 1 | -1, k));
  return (
    <svg width="28" height="10" viewBox="0 0 30 10">
      <line x1={start ? 3 : 2} x2={end ? 27 : 28} y1="5" y2="5" stroke="currentColor" strokeWidth="1.3" />
      {end && head(kind === "bar" ? 27 : 28, 1, "e")}
      {start && head(kind === "bar" ? 3 : 2, -1, "s")}
      {heads}
    </svg>
  );
}

const END_KINDS: { v: TipKind | "none"; title: string }[] = [
  { v: "none", title: "nothing" },
  { v: "arrow", title: "an arrowhead" },
  { v: "twohead", title: "two heads (onto)" },
  { v: "hook", title: "a hook (into)" },
  { v: "bar", title: "a flat end" },
  { v: "dot", title: "a dot" },
];

/** What goes at each end of the line, start | end (as in diagrams; the
 *  line's pattern is chosen separately). */
function EndsGrid({ st }: { st: Style }) {
  const pick = (side: "start" | "end", v: TipKind | "none") => {
    const tip = v === "none" || v === "arrow" ? undefined : v;
    applyStyle(side === "start" ? { arrowStart: v === "arrow", startTip: tip } : { arrowEnd: v === "arrow", endTip: tip });
  };
  const col = (side: "start" | "end") => {
    const cur = endKind(st, side) ?? "none";
    return (
      <div className="col">
        {END_KINDS.map((k) => (
          <button key={k.v} className={cur === k.v ? "active" : ""} title={`${side === "start" ? "Start" : "End"}: ${k.title}`} onClick={() => pick(side, k.v)} data-testid={`${side}-${k.v}`}>
            <TipIcon kind={k.v} dir={side === "start" ? -1 : 1} />
          </button>
        ))}
      </div>
    );
  };
  return (
    <div className="ends-grid" data-testid="ends-grid">
      {col("start")}
      {col("end")}
    </div>
  );
}

const WAVE_ICONS: Record<"snake" | "zigzag" | "coil", React.ReactNode> = {
  snake: <path d="M2 5q2.5-5 5 0t5 0 5 0 5 0 5 0 5 0" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  zigzag: <path d="M2 5l2.5-3.5 5 7 5-7 5 7 5-7 5 7 2.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />,
  coil: <path d="M2 5c3-6 7-6 4 0s1 6 4 0 7-6 4 0 1 6 4 0 7-6 4 0 1 6 4 0" fill="none" stroke="currentColor" strokeWidth="1.1" />,
};

/** Solid, dashed, dotted, wavy, zigzag, coil: one choice. */
function LinePatterns({ st, waves }: { st: Style; waves: boolean }) {
  const cur = st.wave && st.wave !== "brace" ? st.wave : st.dash;
  const line = (dash?: string) => <svg width="24" height="10" viewBox="0 0 34 10"><line x1="2" x2="32" y1="5" y2="5" stroke="currentColor" strokeWidth="1.6" strokeDasharray={dash} strokeLinecap={dash === "1.5 4" ? "round" : undefined} /></svg>;
  type V = Dash | "snake" | "zigzag" | "coil";
  const options: { v: V; label: React.ReactNode; title: string; k?: string }[] = [
    { v: "solid", label: line(), title: "Solid (_)", k: "_" },
    { v: "dashed", label: line("5 4"), title: "Dashed (-)", k: "-" },
    { v: "dotted", label: line("1.5 4"), title: "Dotted (.)", k: "." },
  ];
  if (waves) for (const w of WAVES) if (w.w !== "brace") options.push({ v: w.w, label: <svg width="24" height="10" viewBox="0 0 34 10">{WAVE_ICONS[w.w]}</svg>, title: w.name });
  return (
    <div className="line-patterns">
      <Seg<V> value={cur} testid="line" onPick={(v) => applyStyle(v === "solid" || v === "dashed" || v === "dotted" ? { dash: v } : { dash: "solid", wave: v })} options={options} />
      {waves && st.wave && st.wave !== "brace" && (
        <input type="range" className="wave-freq" data-testid="wave-freq" title="Waves per length" min={0.25} max={3} step={0.05} value={st.waveFreq ?? 1} onChange={(e) => applyStyle({ waveFreq: parseFloat(e.target.value) })} />
      )}
    </div>
  );
}
