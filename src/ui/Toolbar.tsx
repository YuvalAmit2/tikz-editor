import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { copyTikz, switchMode, flipH, flipV, newFigure, open, rotate90, save, setSnapKind, setTool } from "../actions";
import { store, useStore, type PointLook, type ToolName } from "../store";

/** An icon: every line is 1.25 wide. */
const I = ({ children }: { children: React.ReactNode; crisp?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const TOOLS: { tool: ToolName; key: string; label: string; icon: React.ReactNode }[] = [
  { tool: "select", key: "", label: "Select (Space)", icon: <I><path d="M5 3l10 7-4.5 1L8 16z" fill="currentColor" stroke="none" /></I> },
  { tool: "line", key: "L", label: "Line", icon: <I><path d="M4 16L16 4" /></I> },
  { tool: "polyline", key: "P", label: "Polyline / polygon", icon: <I><path d="M3 15l4-9 5 6 5-8" /></I> },
  { tool: "curve", key: "B", label: "Curve through points", icon: <I><path d="M3 15C5 4 9 4 10 10s5 6 7-5" /><circle cx="3" cy="15" r="1.2" fill="currentColor" /><circle cx="10" cy="10" r="1.2" fill="currentColor" /><circle cx="17" cy="5" r="1.2" fill="currentColor" /></I> },
  { tool: "sketch", key: "S", label: "Sketch (smooths your stroke)", icon: <I><path d="M13.2 2.8l3 3-8.4 8.4-3.6.6.6-3.6z" /><path d="M11.3 4.7l3 3" /><path d="M4.5 17.6c1.6-1.3 3 1.3 4.6 0s3-1.3 4.6 0" /></I> },
  { tool: "rect", key: "R", label: "Rectangle", icon: <I><rect x="3.5" y="5" width="13" height="10" /></I> },
  { tool: "ngon", key: "N", label: "Regular polygon (drag from the middle to a corner or to the middle of a side; ⇧ sits it on a side; sides in the style panel)", icon: <I><path d="M10 3l6.1 3.5v7L10 17l-6.1-3.5v-7z" /></I> },
  { tool: "ellipse", key: "E", label: "Ellipse (⇧ for a circle)", icon: <I><ellipse cx="10" cy="10" rx="7.5" ry="4.5" /></I> },
  { tool: "point", key: "D", label: "Point (dot)", icon: <I><circle cx="10" cy="10" r="2.5" fill="currentColor" /></I> },
  { tool: "text", key: "T", label: "Text / math label", icon: <I><path d="M5 5h10M10 5v11" /></I> },
  { tool: "fill", key: "F", label: "Paint bucket: click inside a closed region to fill it", icon: <I><path d="M3.2 9.2L9 3.4l6.2 6.2-5.8 5.8a1.6 1.6 0 01-2.3 0L3.2 11.5a1.6 1.6 0 010-2.3z" /><path d="M3.4 9.6h11.6" /><path d="M8.2 4.2L6.3 2.3" /><path d="M16.8 12.2c.9 1.3 1.4 2.3 1.4 3a1.4 1.4 0 01-2.8 0c0-.7.5-1.7 1.4-3z" fill="currentColor" stroke="none" /></I> },
  { tool: "trim", key: "X", label: "Trim: click a piece, or drag across pieces, to cut it away at the crossings", icon: <I><circle cx="6" cy="14" r="2.3" /><circle cx="14" cy="14" r="2.3" /><path d="M7.5 12.3L15 3M12.5 12.3L5 3" /></I> },
];

/** A toolbar button with its shortcut written under it. */
function Btn({ k: key, title, active, disabled, onClick, children, testid }: { k?: string; title: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode; testid?: string }) {
  const show = useStore((s) => s.settings.showKeys && s.settings.showToolbarKeys);
  const k = show ? key : undefined;
  return (
    <button className={"tool" + (active ? " active" : "")} title={title} disabled={disabled} onClick={onClick} data-testid={testid}>
      {children}
      {k && <span className={"key" + (k === "␣" ? " space" : "")}>{k}</span>}
    </button>
  );
}

/** The key for a tool: settings.toolKeys can change the defaults. */
export function toolKey(t: { tool: ToolName; key: string }): string {
  return store.get().settings.toolKeys?.[t.tool] ?? t.key;
}

/** Short names for the overflow menu. */
const SHORT: Record<ToolName, string> = { select: "Select", line: "Line", polyline: "Polyline", curve: "Curve", sketch: "Sketch", rect: "Rectangle", ngon: "Polygon", ellipse: "Ellipse", point: "Point", text: "Text", fill: "Fill", trim: "Trim" } as Record<ToolName, string>;

const UNDO_ICON = <I><path d="M7 5L3.5 8.5 7 12" /><path d="M4 8.5h7a4.5 4.5 0 010 9H8" /></I>;
const REDO_ICON = <I><path d="M13 5l3.5 3.5L13 12" /><path d="M16 8.5H9a4.5 4.5 0 000 9h3" /></I>;
const FLIPH_ICON = <I><path d="M10 3v14" opacity="0.45" /><path d="M7.5 6.5L3.5 14h4zM12.5 6.5l4 7.5h-4z" /></I>;
const FLIPV_ICON = <I><path d="M3 10h14" opacity="0.45" /><path d="M6 7.5L13.5 3.5v4zM6 12.5l7.5 4v-4z" /></I>;
const ROT_ICON = <I><path d="M15 9a5 5 0 10-1.5 4.5" /><path d="M15 4v5h-5" /></I>;
const SNAP_ICON = <I><path d="M5 4v6a5 5 0 0010 0V4" /><path d="M5 4h3v6a2 2 0 004 0V4h3" /><path d="M5 7h3M12 7h3" /></I>;

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const hasSel = useStore((s) => s.selection.length > 0);
  const diag = useStore((s) => !!s.scene.diagram);
  // The tools, undo, flips and snapping sit in a row that wraps; what wraps
  // onto the (invisible) second row goes into the » menu, so New…Settings on
  // the right always stay in view however narrow the window.
  const fit = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState<string[]>([]);
  useLayoutEffect(() => {
    const el = fit.current;
    if (!el) return;
    const measure = () => {
      const kids = [...el.children] as HTMLElement[];
      const gone: string[] = [];
      kids.forEach((k, i) => {
        const key = k.dataset.ov;
        if (!key) return;
        if (k.offsetTop > 30) gone.push(key);
        else if (key.startsWith("sep") && kids.slice(i + 1).some((n) => n.dataset.ov && n.offsetTop > 30)) gone.push(key);
      });
      setOff((o) => (o.join() === gone.join() ? o : gone));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(el.parentElement!);
    return () => ro.disconnect();
  });
  const hid = (k: string) => (off.includes(k) ? "off" : undefined);
  return (
    <div className={"toolbar" + (diag ? " diagram-mode" : "")}>
      <div className="tb-fit" ref={fit} data-testid="toolbar-fit">
      {diag && <span className="mode-name" data-testid="diagram-mode">Diagram</span>}
      {!diag && <>
        {TOOLS.map((t, i) => (
          <span key={t.tool} className="tool-slot" data-ov={"tool-" + t.tool} data-off={hid("tool-" + t.tool)}>
          {(i === 1 || t.tool === "rect" || t.tool === "text") && <span className="mini-sep" />}
          {t.tool === "line" ? (
            <LineSlot active={tool === "line"} k={toolKey(t)} />
          ) : t.tool === "select" ? (
            <SelectSlot active={tool === "select"} />
          ) : t.tool === "ngon" ? (
            <NgonSlot active={tool === "ngon"} k={toolKey(t)} />
          ) : t.tool === "point" ? (
            <PointSlot active={tool === "point"} k={toolKey(t)} />
          ) : (
            <Btn k={toolKey(t)} active={tool === t.tool} title={`${t.label} (${toolKey(t)})`} testid={`tool-${t.tool}`} onClick={() => setTool(t.tool)}>
              {t.icon}
            </Btn>
          )}
          </span>
        ))}
      <div className="sep" data-ov="sep1" data-off={hid("sep1")} /></>}
        <span className="tb-item" data-ov="undo" data-off={hid("undo")}>
          <Btn k="⌘Z" title="Undo (⌘Z)" onClick={() => store.undo()}>{UNDO_ICON}</Btn>
        </span>
        <span className="tb-item" data-ov="redo" data-off={hid("redo")}>
          <Btn k="⇧⌘Z" title="Redo (⇧⌘Z)" onClick={() => store.redo()}>{REDO_ICON}</Btn>
        </span>
      {!diag && <><div className="sep" data-ov="sep2" data-off={hid("sep2")} />
        <span className="tb-item" data-ov="flipH" data-off={hid("flipH")}>
          <Btn k="⇧H" disabled={!hasSel} title="Flip horizontally (⇧H)" onClick={flipH}>{FLIPH_ICON}</Btn>
        </span>
        <span className="tb-item" data-ov="flipV" data-off={hid("flipV")}>
          <Btn k="⇧V" disabled={!hasSel} title="Flip vertically (⇧V)" onClick={flipV}>{FLIPV_ICON}</Btn>
        </span>
        <span className="tb-item" data-ov="rotate" data-off={hid("rotate")}>
          <Btn k="⇧R" disabled={!hasSel} title="Rotate 90° counter-clockwise (⇧R)" onClick={() => rotate90(1)}>{ROT_ICON}</Btn>
        </span>
      <div className="sep" data-ov="sep3" data-off={hid("sep3")} />
        <span className="tb-item" data-ov="snap" data-off={hid("snap")}>
          <SnapMenu />
        </span></>}
      </div>
      {off.some((k) => !k.startsWith("sep")) && <MoreMenu off={off} />}
      <div className="spacer" />
      <div className="group files">
        <button className="text-btn" title="New figure (⌘N)" onClick={newFigure} data-testid="new-figure">New</button>
        {diag ? (
          <button className="text-btn" title="Turn this diagram into a figure (same file)" onClick={() => void switchMode()} data-testid="to-figure">Figure</button>
        ) : (
          <button className="text-btn" title="Turn this figure into a commutative diagram (tikz-cd; same file)" onClick={() => void switchMode()} data-testid="new-diagram">Diagram</button>
        )}
        <button className="text-btn" title="Open (⌘O)" onClick={open}>Open</button>
        <button className="text-btn primary" title="Save (⌘S)" onClick={() => save()}>Save</button>
        <button className="text-btn" title="Copy a tikzpicture to paste into your document" data-testid="copy-tikz" onClick={copyTikz}>Copy</button>
        <Btn k="⌘K" title="Commands (⌘K)" onClick={() => store.set({ palette: true })}>
          <span className="glyph">⌘</span>
        </Btn>
        <Btn k="⌘," title="Settings (⌘,)" testid="open-settings" onClick={() => store.set({ showSettings: true })}>
          <I>
            <path d="M8.6 2.5h2.8l.4 2.1 1.5.9 2-.8 1.4 2.4-1.6 1.4v1.8l1.6 1.4-1.4 2.4-2-.8-1.5.9-.4 2.1H8.6l-.4-2.1-1.5-.9-2 .8-1.4-2.4 1.6-1.4V9.1L3.3 7.7l1.4-2.4 2 .8 1.5-.9z" />
            <circle cx="10" cy="10" r="2.4" />
          </I>
        </Btn>
      </div>
    </div>
  );
}

/** The » button: the toolbar buttons that didn't fit, as a menu. */
function MoreMenu({ off }: { off: string[] }) {
  const [open, setOpen] = useState(false);
  const tool = useStore((s) => s.tool);
  const hasSel = useStore((s) => s.selection.length > 0);
  const st = useStore((s) => s.settings);
  const root = useRef<HTMLSpanElement>(null);
  useCloseOutside(open, root, () => setOpen(false));
  const act = (f: () => void) => () => {
    setOpen(false);
    f();
  };
  const item = (key: string, icon: React.ReactNode, label: string, k: string, f: () => void, opts: { checked?: boolean; disabled?: boolean } = {}) => (
    <button key={key} className={opts.checked ? "checked" : ""} disabled={opts.disabled} data-testid={"more-" + key} onClick={act(f)}>
      <span className="kind-row">{icon}{label}</span>
      {k && <span className="pkey">{k}</span>}
    </button>
  );
  const rows: React.ReactNode[] = [];
  let lastGroup = "";
  for (const key of off) {
    if (key.startsWith("sep")) continue;
    const group = key.startsWith("tool-") ? "tools" : key === "undo" || key === "redo" ? "undo" : key === "snap" ? "snap" : "flip";
    if (lastGroup && group !== lastGroup) rows.push(<div key={"s" + key} className="sep" />);
    lastGroup = group;
    if (key.startsWith("tool-")) {
      const t = TOOLS.find((x) => "tool-" + x.tool === key)!;
      rows.push(item(key, t.icon, SHORT[t.tool], t.tool === "select" ? "Space" : toolKey(t), () => setTool(t.tool), { checked: tool === t.tool }));
    } else if (key === "undo") rows.push(item(key, UNDO_ICON, "Undo", "⌘Z", () => store.undo()));
    else if (key === "redo") rows.push(item(key, REDO_ICON, "Redo", "⇧⌘Z", () => store.redo()));
    else if (key === "flipH") rows.push(item(key, FLIPH_ICON, "Flip horizontally", "⇧H", flipH, { disabled: !hasSel }));
    else if (key === "flipV") rows.push(item(key, FLIPV_ICON, "Flip vertically", "⇧V", flipV, { disabled: !hasSel }));
    else if (key === "rotate") rows.push(item(key, ROT_ICON, "Rotate 90°", "⇧R", () => rotate90(1), { disabled: !hasSel }));
    else if (key === "snap") {
      const on = (k: (typeof SNAP_ITEMS)[number]["k"]) => (k === "grid" ? st.snapToGrid : st.snapToObjects && st.snapKinds[k]);
      rows.push(<div key="snap-title" className="menu-title"><span className="kind-row">{SNAP_ICON}Snap to</span></div>);
      for (const i of SNAP_ITEMS)
        rows.push(
          <label key={"snap-" + i.k} className="check-item">
            <input type="checkbox" checked={on(i.k)} onChange={(e) => {
                void setSnapKind(i.k, e.target.checked);
                e.target.blur();
              }} />
            <span>{i.label}</span>
            {i.hint && <span className="pkey">{i.hint}</span>}
          </label>,
        );
    }
  }
  return (
    <span className="snap-slot more-slot" ref={root}>
      <button className={"tool more" + (open ? " active" : "")} title="More tools" data-testid="toolbar-more" onClick={() => setOpen(!open)}>
        <I><path d="M5 6l4 4-4 4M11 6l4 4-4 4" /></I>
      </button>
      {open && (
        <div className="context-menu snap-menu more-menu" data-testid="toolbar-more-menu">
          {rows}
        </div>
      )}
    </span>
  );
}

const BRACE_ICON = (
  <I>
    <path d="M3 13.5q0-2.5 2.5-2.5h2.5q2 0 2-3.5q0 3.5 2 3.5h2.5q2.5 0 2.5 2.5" />
  </I>
);
const LINE_KINDS: { kind: "line" | "brace"; label: string; icon: React.ReactNode }[] = [
  { kind: "line", label: "Line", icon: TOOLS[1].icon },
  { kind: "brace", label: "Curly brace", icon: BRACE_ICON },
];

/** Closes a menu on a click outside it or Escape. */
function useCloseOutside(open: boolean, root: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
}

/** The Line tool, with a small menu (the arrow beside it, or a right-click)
 *  to draw a curly brace instead. */
function LineSlot({ active, k }: { active: boolean; k: string }) {
  const kind = useStore((s) => s.lineKind);
  const open = useStore((s) => s.lineMenu);
  const root = useRef<HTMLSpanElement>(null);
  useCloseOutside(open, root, () => store.set({ lineMenu: false }));
  const cur = LINE_KINDS.find((x) => x.kind === kind)!;
  return (
    <span className="snap-slot line-slot" ref={root} onContextMenu={(e) => {
        e.preventDefault();
        store.set({ lineMenu: !open });
      }}>
      <Btn k={k} active={active} title={`${cur.label} (${k}); the arrow beside it picks a line or a curly brace`} testid="tool-line" onClick={() => setTool("line")}>
        {cur.icon}
      </Btn>
      <button className="tool-caret" title="Line or curly brace" data-testid="line-kinds" onClick={() => store.set({ lineMenu: !open })}>
        <svg width="7" height="5" viewBox="0 0 7 5"><path d="M.5 1l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.1" /></svg>
      </button>
      {open && (
        <div className="context-menu snap-menu" data-testid="line-kind-menu">
          {LINE_KINDS.map((x) => (
            <button key={x.kind} className={x.kind === kind ? "checked" : ""} data-testid={"line-kind-" + x.kind} onClick={() => {
                store.set({ lineKind: x.kind, lineMenu: false });
                setTool("line");
              }}>
              <span className="kind-row">{x.icon}{x.label}</span>
              {x.kind === kind && <span className="pkey">✓</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export const POINT_LOOKS: { look: PointLook; label: string; icon: React.ReactNode }[] = [
  { look: "dot", label: "Dot", icon: <I><circle cx="10" cy="10" r="2.5" fill="currentColor" /></I> },
  { look: "vtick", label: "Vertical", icon: <I><path d="M3 12h14" opacity="0.4" /><path d="M10 7v6" strokeWidth="1.6" /></I> },
  { look: "htick", label: "Horizontal", icon: <I><path d="M10 4v12" opacity="0.4" /><path d="M7 10h6" strokeWidth="1.6" /></I> },
  { look: "normal", label: "Orthogonal", icon: <I><path d="M3 15C7 13 12 9 17 4" opacity="0.4" /><path d="M8 8.5l3.4 4" strokeWidth="1.6" /></I> },
];

const LASSO_ICON = (
  <I>
    <path d="M10 4c4 0 7 1.6 7 4s-3 4-7 4c-1 0-2-.1-2.8-.3" strokeDasharray="2 2" />
    <path d="M7.2 11.7C5 11 3 10 3 8c0-2 3-4 7-4" strokeDasharray="2 2" />
    <path d="M7.2 11.7c-.8 1.3-.6 3.2 1 4.3" />
  </I>
);
const SELECT_KINDS: { kind: "box" | "lasso"; label: string; icon: React.ReactNode }[] = [
  { kind: "box", label: "Box", icon: TOOLS[0].icon },
  { kind: "lasso", label: "Lasso", icon: LASSO_ICON },
];

/** The Select tool, with a menu (the arrow beside it, or a right-click) to
 *  drag out a box or a free loop. */
function SelectSlot({ active }: { active: boolean }) {
  const kind = useStore((s) => s.selectKind);
  const open = useStore((s) => s.selectMenu);
  const root = useRef<HTMLSpanElement>(null);
  useCloseOutside(open, root, () => store.set({ selectMenu: false }));
  const cur = SELECT_KINDS.find((x) => x.kind === kind)!;
  return (
    <span className="snap-slot line-slot" ref={root} onContextMenu={(e) => {
        e.preventDefault();
        store.set({ selectMenu: !open });
      }}>
      <Btn k="␣" active={active} title={`Select: ${cur.label.toLowerCase()} (Space)`} testid="tool-select" onClick={() => setTool("select")}>
        {cur.icon}
      </Btn>
      <button className="tool-caret" title="Box or lasso" data-testid="select-kinds" onClick={() => store.set({ selectMenu: !open })}>
        <svg width="7" height="5" viewBox="0 0 7 5"><path d="M.5 1l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.1" /></svg>
      </button>
      {open && (
        <div className="context-menu snap-menu" data-testid="select-kind-menu">
          {SELECT_KINDS.map((x) => (
            <button key={x.kind} className={x.kind === kind ? "checked" : ""} data-testid={"select-kind-" + x.kind} onClick={() => {
                store.set({ selectKind: x.kind, selectMenu: false });
                setTool("select");
              }}>
              <span className="kind-row">{x.icon}{x.label}</span>
              {x.kind === kind && <span className="pkey">✓</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

const HEX = "M10 3l6.1 3.5v7L10 17l-6.1-3.5v-7z";
const NGON_KINDS: { by: "vertex" | "edge"; label: string; hint: string; icon: React.ReactNode }[] = [
  { by: "vertex", label: "Vertex", hint: "drag to a corner", icon: <I><path d={HEX} /><path d="M10 10l6.1-3.5" strokeDasharray="1.6 1.4" /><circle cx="16.1" cy="6.5" r="1.3" fill="currentColor" stroke="none" /></I> },
  { by: "edge", label: "Edge", hint: "drag to the middle of a side", icon: <I><path d={HEX} /><path d="M10 10h6.1" strokeDasharray="1.6 1.4" /><circle cx="16.1" cy="10" r="1.3" fill="currentColor" stroke="none" /></I> },
];

/** The regular polygon tool, with a menu (the arrow beside it, or a
 *  right-click): the drag ends at a corner or at the middle of a side. */
function NgonSlot({ active, k }: { active: boolean; k: string }) {
  const by = useStore((s) => s.ngonBy);
  const open = useStore((s) => s.ngonMenu);
  const root = useRef<HTMLSpanElement>(null);
  useCloseOutside(open, root, () => store.set({ ngonMenu: false }));
  const cur = NGON_KINDS.find((x) => x.by === by)!;
  return (
    <span className="snap-slot line-slot" ref={root} onContextMenu={(e) => {
        e.preventDefault();
        store.set({ ngonMenu: !open });
      }}>
      <Btn k={k} active={active} title={`Regular polygon by ${cur.label.toLowerCase()}: ${cur.hint} (${k})`} testid="tool-ngon" onClick={() => setTool("ngon")}>
        {cur.icon}
      </Btn>
      <button className="tool-caret" title="By a corner or by a side" data-testid="ngon-kinds" onClick={() => store.set({ ngonMenu: !open })}>
        <svg width="7" height="5" viewBox="0 0 7 5"><path d="M.5 1l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.1" /></svg>
      </button>
      {open && (
        <div className="context-menu snap-menu" data-testid="ngon-kind-menu">
          {NGON_KINDS.map((x) => (
            <button key={x.by} className={x.by === by ? "checked" : ""} data-testid={"ngon-by-" + x.by} title={x.hint} onClick={() => {
                store.set({ ngonBy: x.by, ngonMenu: false });
                setTool("ngon");
              }}>
              <span className="kind-row">{x.icon}{x.label}</span>
              {x.by === by && <span className="pkey">✓</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** The Point tool (its look: dot or dash, is picked in the style panel). */
function PointSlot({ active, k }: { active: boolean; k: string }) {
  const look = useStore((s) => s.pointLook);
  const cur = POINT_LOOKS.find((x) => x.look === look)!;
  return (
    <Btn k={k} active={active} title={`${cur.label} (${k})`} testid="tool-point" onClick={() => setTool("point")}>
      {cur.icon}
    </Btn>
  );
}

const SNAP_ITEMS: { k: "grid" | "points" | "midpoints" | "centres" | "intersections" | "onObjects" | "guides"; label: string; hint?: string }[] = [
  { k: "grid", label: "Grid", hint: "G" },
  { k: "points", label: "Points and ends" },
  { k: "midpoints", label: "Midpoints" },
  { k: "centres", label: "Centres of circles" },
  { k: "intersections", label: "Crossings" },
  { k: "onObjects", label: "On lines and curves" },
  { k: "guides", label: "Smart guides", hint: "align, spacing, symmetry" },
];

/** The snapping button: a menu of what to snap to. */
function SnapMenu() {
  const open = useStore((s) => s.snapMenu);
  const st = useStore((s) => s.settings);
  const root = useRef<HTMLSpanElement>(null);
  const on = (k: (typeof SNAP_ITEMS)[number]["k"]) => (k === "grid" ? st.snapToGrid : st.snapToObjects && st.snapKinds[k]);
  const any = SNAP_ITEMS.some((i) => on(i.k));
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) store.set({ snapMenu: false });
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && store.set({ snapMenu: false });
    window.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    <span className="snap-slot" ref={root}>
      <Btn title="Snapping" active={any} testid="snap-menu" onClick={() => store.set({ snapMenu: !open })}>
        <I><path d="M5 4v6a5 5 0 0010 0V4" /><path d="M5 4h3v6a2 2 0 004 0V4h3" /><path d="M5 7h3M12 7h3" /></I>
      </Btn>
      {open && (
        <div className="context-menu snap-menu" data-testid="snap-menu-list">
          <div className="menu-title">Snap to</div>
          {SNAP_ITEMS.map((i) => (
            <label key={i.k} className="check-item">
              <input type="checkbox" checked={on(i.k)} onChange={(e) => {
                  void setSnapKind(i.k, e.target.checked);
                  e.target.blur(); // keys go back to the canvas
                }} data-testid={"snap-" + i.k} />
              <span>{i.label}</span>
              {i.hint && <span className="pkey">{i.hint}</span>}
            </label>
          ))}
          <div className="menu-note">⌥ while dragging: no snapping</div>
        </div>
      )}
    </span>
  );
}
