// Drawing a diagram on the canvas (world coordinates: cm, y up).
import { useStore, type AppState } from "../store";
import { ptToCm } from "../model/geometry";
import { xcolorCss } from "../model/xcolor";
import type { Vec } from "../model/types";
import { LabelView } from "../ui/Canvas";
import { HoverBand } from "../ui/HoverBand";
import { arrowLabel, cellLabel, layoutOf } from "./labels";
import { bezPoint, bezSlice, bezTangent, type Layout } from "./layout";
import { TIP, cellAt, moveCells, type DTip, type DiagArrow, type Diagram } from "./model";

const SEL = "#2f6fed";

type Bez = [Vec, Vec, Vec, Vec];
const bezD = (b: Bez) => `M${b[0].x},${b[0].y} C${b[1].x},${b[1].y} ${b[2].x},${b[2].y} ${b[3].x},${b[3].y}`;

export function DiagramView({ d, z, view }: { d: Diagram; z: number; view: { minX: number; maxX: number; minY: number; maxY: number } }) {
  const L = layoutOf(d);
  const sel = useStore((s) => s.selection);
  const hover = useStore((s) => s.diagHover);
  const drag = useStore((s) => s.diagDrag);
  const move = useStore((s) => s.diagMove);
  const marquee = useStore((s) => s.marquee);
  const hoverArrow = useStore((s) => s.hoverObj);
  const selected = new Set(sel);
  const ha = hoverArrow && !selected.has(hoverArrow) && !drag && !move && !marquee ? d.arrows.find((a) => a.id === hoverArrow) : undefined;
  return (
    <g data-testid="diagram">
      <CellGrid L={L} z={z} view={view} />
      {ha && <ArrowHover a={ha} L={L} z={z} />}
      {hover && !hoverArrow && !drag && !move && !marquee && <HoverCell L={L} d={d} r={hover.r} c={hover.c} inner={hover.inner} z={z} selected={selected} />}
      {d.arrows.map((a) => selected.has(a.id) && <ArrowHighlight key={"h" + a.id} a={a} L={L} z={z} />)}
      {d.cells.map((c) => {
        if (!selected.has(c.id)) return null;
        const p = L.centre(c);
        const s = L.textSize(c) ?? { w: 0.2, h: 0.2 };
        const pad = 0.08;
        return <rect key={"s" + c.id} x={p.x - s.w / 2 - pad} y={p.y - s.h / 2 - pad} width={s.w + 2 * pad} height={s.h + 2 * pad} rx={0.06} fill="rgba(47,111,237,0.1)" stroke={SEL} strokeWidth={1.2 / z} data-testid="cell-selected" />;
      })}
      {d.arrows.map((a) => (
        <ArrowView key={a.id} a={a} L={L} d={d} z={z} />
      ))}
      {d.cells.map((c) => {
        if (!c.text.trim()) return null;
        const faded = move && selected.has(c.id);
        const o = cellLabel(d, c, L.centre(c));
        return (
          <g key={c.id} data-cell={c.id} opacity={faded ? 0.35 : 1}>
            <LabelView o={o} z={z} />
          </g>
        );
      })}
      {move && <MovePreview d={d} L={L} dr={move.dr} dc={move.dc} ok={move.ok} z={z} />}
      {drag && <DragPreview L={L} d={d} drag={drag} z={z} />}
    </g>
  );
}

/** Dashed lines between cells: a square grid, or hexagons tiling the plane. */
function CellGrid({ L, z, view }: { L: Layout; z: number; view: { minX: number; maxX: number; minY: number; maxY: number } }) {
  const d = L.d;
  const out: React.ReactElement[] = [];
  const a = L.rcAt({ x: view.minX, y: view.maxY });
  const b = L.rcAt({ x: view.maxX, y: view.minY });
  const r0 = a.r - 1, r1 = b.r + 1, c0 = a.c - 2, c1 = b.c + 2;
  if ((r1 - r0) * (c1 - c0) > 6000) return null;
  // The dash period is a power of two times a fixed length, so zooming never
  // slides the dashes along the lines: they only change size, in steps.
  const per = 0.05 * 2 ** Math.round(Math.log2(9 / z / 0.05));
  const st = { stroke: "#c4c8cf", strokeWidth: 1 / z, strokeDasharray: `${(per * 5) / 9} ${(per * 4) / 9}` };
  if (d.lattice === "square") {
    // The dashes are fixed to the drawing (each line starts on a whole
    // dash period), so they move with it when the view moves.
    const y0 = Math.floor(view.minY / per) * per;
    const x0 = Math.floor(view.minX / per) * per;
    for (let c = c0; c <= c1; c++) {
      const x = L.x(c) - L.cu(c) / 2;
      out.push(<line key={"c" + c} x1={x} x2={x} y1={y0} y2={view.maxY} {...st} />);
    }
    for (let r = r0; r <= r1; r++) {
      const y = L.y(r) + L.ru(r) / 2;
      out.push(<line key={"r" + r} x1={x0} x2={view.maxX} y1={y} y2={y} {...st} />);
    }
  } else {
    // Hexagons tiling the plane, one per cell. Each hexagon adds its upper
    // left, top and right edges, so every edge is drawn once (the dashes line up).
    let path = "";
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        if (((r + c) % 2 + 2) % 2) continue;
        const [t, ur, lr, , , ul] = L.hexCorners(r, c);
        path += `M${ul.x},${ul.y}L${t.x},${t.y}L${ur.x},${ur.y}L${lr.x},${lr.y}`;
      }
    out.push(<path key="hex" d={path} fill="none" {...st} />);
  }
  return <g pointerEvents="none" data-testid="diagram-grid">{out}</g>;
}

function HoverCell({ L, d, r, c, inner, z, selected }: { L: Layout; d: Diagram; r: number; c: number; inner: boolean; z: number; selected: Set<string> }) {
  const cell = cellAt(d, r, c);
  // A selected cell already has its (solid) ring: no dashed one over it.
  const ring = !(cell && selected.has(cell.id));
  const R = L.cellRect(r, c);
  const I = L.inner(r, c, cell);
  return (
    <g pointerEvents="none" data-testid="hover-cell">
      {d.lattice === "hex" ? (
        <polygon points={L.hexCorners(r, c).map((p) => `${p.x},${p.y}`).join(" ")} fill={!inner && cell ? "rgba(47,111,237,0.06)" : "rgba(0,0,0,0.025)"} />
      ) : (
        <rect x={R.minX} y={R.minY} width={R.maxX - R.minX} height={R.maxY - R.minY} fill={!inner && cell ? "rgba(47,111,237,0.06)" : "rgba(0,0,0,0.025)"} />
      )}
      {ring && <rect data-testid="hover-ring" x={I.minX} y={I.minY} width={I.maxX - I.minX} height={I.maxY - I.minY} rx={Math.min(I.maxX - I.minX, I.maxY - I.minY) / 2} fill={inner ? "rgba(47,111,237,0.08)" : "none"} stroke={inner ? SEL : "#b9bfc9"} strokeWidth={1 / z} strokeDasharray={`${3 / z} ${3 / z}`} />}
    </g>
  );
}

function ArrowHighlight({ a, L, z }: { a: DiagArrow; L: Layout; z: number }) {
  const g = L.arrow(a);
  if (!g) return null;
  return <path d={bezD(bezSlice(g.bez, g.t0, g.t1))} fill="none" stroke={SEL} strokeOpacity={0.28} strokeWidth={15 / z} strokeLinecap="round" pointerEvents="none" data-testid="arrow-selected" />;
}

/** The arrow a click would pick: a thin band along it (as in figures). */
function ArrowHover({ a, L, z }: { a: DiagArrow; L: Layout; z: number }) {
  const g = L.arrow(a);
  if (!g) return null;
  return <HoverBand d={bezD(bezSlice(g.bez, g.t0, g.t1))} z={z} lineCm={ptToCm(a.style.width) * (a.style.line === "double" ? 3.2 : 1)} px={10} testid="arrow-hover" />;
}

function DragPreview({ L, d, drag, z }: { L: Layout; d: Diagram; drag: NonNullable<AppState["diagDrag"]>; z: number }) {
  const from = L.centre(drag.from);
  const to = drag.target ? L.centre(drag.target) : drag.to;
  const T = drag.target ? L.cellRect(drag.target.r, drag.target.c) : null;
  void d;
  return (
    <g pointerEvents="none" data-testid="arrow-preview">
      {T && <rect x={T.minX} y={T.minY} width={T.maxX - T.minX} height={T.maxY - T.minY} fill="rgba(47,111,237,0.08)" stroke={SEL} strokeWidth={1 / z} />}
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={SEL} strokeWidth={1.5 / z} strokeDasharray={`${5 / z} ${3 / z}`} />
    </g>
  );
}

function MovePreview({ d, L, dr, dc, ok, z }: { d: Diagram; L: Layout; dr: number; dc: number; ok: boolean; z: number }) {
  const sel = new Set(useStore((s) => s.selection));
  const m = ok ? moveCells(d, sel, dr, dc) : null;
  void m;
  return (
    <g pointerEvents="none" data-testid="move-preview">
      {d.cells
        .filter((c) => sel.has(c.id))
        .map((c) => {
          const R = L.cellRect(c.r + dr, c.c + dc);
          return <rect key={c.id} x={R.minX} y={R.minY} width={R.maxX - R.minX} height={R.maxY - R.minY} fill={ok ? "rgba(47,111,237,0.1)" : "rgba(220,50,50,0.1)"} stroke={ok ? SEL : "#d33"} strokeWidth={1 / z} />;
        })}
    </g>
  );
}

// ---------------------------------------------------------------- arrows

function ArrowView({ a, L, d, z }: { a: DiagArrow; L: Layout; d: Diagram; z: number }) {
  const g = L.arrow(a);
  if (!g) return null;
  const st = a.style;
  const col = xcolorCss(st.color);
  const lw = Math.max(ptToCm(st.width), 0.75 / z);
  const dbl = st.line === "double";
  const b = bezSlice(g.bez, g.t0, g.t1);
  const len = g.length * (g.t1 - g.t0);
  // The heads are open (tikz-cd's "to"): the line runs right up to the
  // point, pulled back only by its own half width so its end doesn't poke
  // out past it. A double line stops a little earlier, inside the head.
  const tipLen = (t: DTip) => (t === "arrow" || t === "twohead" ? (dbl ? ptToCm(1.2) + lw * 2 : lw * 0.6) : 0);
  const body = len > 1e-6 ? bezSlice(b, Math.min(0.45, tipLen(st.start) / len), 1 - Math.min(0.45, tipLen(st.end) / len)) : b;
  let line: React.ReactElement;
  if (st.line === "squiggly") line = <path d={squiggle(body, ptToCm(st.width))} fill="none" stroke={col} strokeWidth={lw} strokeLinejoin="round" />;
  else if (dbl)
    line = (
      <g>
        <path d={bezD(body)} fill="none" stroke={col} strokeWidth={lw * 3.2} />
        <path d={bezD(body)} fill="none" stroke="white" strokeWidth={lw * 1.2} />
      </g>
    );
  else {
    const dash = st.line === "dashed" ? `${ptToCm(3)} ${ptToCm(3)}` : st.line === "dotted" ? `${ptToCm(st.width)} ${ptToCm(2)}` : undefined;
    line = <path d={bezD(body)} fill="none" stroke={col} strokeWidth={lw} strokeDasharray={dash} strokeLinecap={st.line === "dotted" ? "round" : undefined} />;
  }
  const tEnd = bezTangent(b, 1);
  const tStart = bezTangent(b, 0);
  const unit = (v: Vec, s: number) => {
    const l = Math.hypot(v.x, v.y) || 1;
    return { x: (v.x / l) * s, y: (v.y / l) * s };
  };
  // A label in the middle breaks the line: a gap square to the arrow, as
  // wide as the label is along it (not a box, which looks sheared on a slant).
  const mids = g.labels.filter((l) => l.slot === "mid");
  const maskId = mids.length ? "cut-" + a.id : undefined;
  let mask: React.ReactElement | null = null;
  if (maskId) {
    const xs = b.map((p) => p.x), ys = b.map((p) => p.y);
    const m = 1;
    mask = (
      <mask id={maskId} maskUnits="userSpaceOnUse" x={Math.min(...xs) - m} y={Math.min(...ys) - m} width={Math.max(...xs) - Math.min(...xs) + 2 * m} height={Math.max(...ys) - Math.min(...ys) + 2 * m}>
        <rect x={Math.min(...xs) - m} y={Math.min(...ys) - m} width={Math.max(...xs) - Math.min(...xs) + 2 * m} height={Math.max(...ys) - Math.min(...ys) + 2 * m} fill="white" />
        {mids.map((l) => {
          const rel = l.angle ? 0 : l.dir;
          const along = Math.abs(Math.cos(rel)) * l.size.w + Math.abs(Math.sin(rel)) * l.size.h;
          const gap = along + 2 * 0.06;
          const across = 4 * lw + 1;
          const deg = (l.dir * 180) / Math.PI;
          return <rect key={l.slot} x={l.c.x - gap / 2} y={l.c.y - across / 2} width={gap} height={across} fill="black" transform={`rotate(${deg} ${l.c.x} ${l.c.y})`} />;
        })}
      </mask>
    );
  }
  return (
    <g data-arrow={a.id}>
      {mask}
      <g mask={maskId ? `url(#${maskId})` : undefined}>{line}</g>
      <Tip kind={st.end} p={b[3]} u={unit(tEnd, 1)} travel={unit(tEnd, 1)} lw={ptToCm(st.width)} z={z} col={col} dbl={dbl} flip={!!st.hookFlip} />
      <Tip kind={st.start} p={b[0]} u={unit(tStart, -1)} travel={unit(tStart, 1)} lw={ptToCm(st.width)} z={z} col={col} dbl={dbl} flip={!!st.hookFlip} />
      {g.labels.map((l) => {
        const o = arrowLabel(d, a, l.slot, l.c);
        return (
          <g key={l.slot} transform={l.angle ? `rotate(${l.angle} ${l.c.x} ${l.c.y})` : undefined} data-label={l.slot}>
            <LabelView o={o} z={z} />
          </g>
        );
      })}
    </g>
  );
}

/** A wavy line along a cubic (tikz-cd's squiggly): smooth, one cubic per
 *  half wave (the sine's peaks and zero crossings, with their slopes). */
function squiggle(b: Bez, lw: number): string {
  const wl = Math.max(9.25 * lw, ptToCm(3.2));
  const amp = Math.max(1.9 * lw, ptToCm(0.8));
  // Arc length table along the curve.
  const N = 400;
  const ts: number[] = [0];
  const ls: number[] = [0];
  let prev = bezPoint(b, 0);
  for (let i = 1; i <= N; i++) {
    const q = bezPoint(b, i / N);
    ls.push(ls[i - 1] + Math.hypot(q.x - prev.x, q.y - prev.y));
    ts.push(i / N);
    prev = q;
  }
  const total = ls[N];
  const tAt = (l: number) => {
    let i = 1;
    while (i < N && ls[i] < l) i++;
    const f = ls[i] > ls[i - 1] ? (l - ls[i - 1]) / (ls[i] - ls[i - 1]) : 0;
    return ts[i - 1] + f * (ts[i] - ts[i - 1]);
  };
  const pad = Math.min(total / 4, 6 * lw);
  // The waves fit a whole number of half waves into the middle part.
  const span = total - 2 * pad;
  const halves = Math.max(0, Math.round((2 * span) / wl));
  const h = halves ? span / halves : 0;
  // A point on the wave at arc length l (offset k along the normal), and its tangent.
  const at = (l: number) => {
    const t = tAt(l);
    const q = bezPoint(b, t);
    const T = bezTangent(b, t);
    const n = Math.hypot(T.x, T.y) || 1;
    const u = { x: T.x / n, y: T.y / n };
    const ph = l < pad || l > total - pad || !h ? 0 : ((l - pad) / h) * Math.PI;
    const k = Math.sin(ph) * amp;
    const dk = l < pad || l > total - pad || !h ? 0 : (Math.cos(ph) * amp * Math.PI) / h; // dk/dl
    return { p: { x: q.x - u.y * k, y: q.y + u.x * k }, d: { x: u.x - u.y * dk, y: u.y + u.x * dk } };
  };
  // Stations: start, every quarter wave in the middle, end.
  const st: number[] = [0];
  if (h) for (let i = 0; i <= 2 * halves; i++) st.push(pad + (i * h) / 2);
  st.push(total);
  let path = "";
  let A = at(0);
  path += `M${A.p.x},${A.p.y}`;
  for (let i = 1; i < st.length; i++) {
    const dl = st[i] - st[i - 1];
    if (dl <= 1e-9) continue;
    const B = at(st[i]);
    const k = dl / 3;
    path += ` C${A.p.x + A.d.x * k},${A.p.y + A.d.y * k} ${B.p.x - B.d.x * k},${B.p.y - B.d.y * k} ${B.p.x},${B.p.y}`;
    A = B;
  }
  return path;
}

/** A tip at p; u points out of the arrow there, travel along the arrow. */
export function Tip({ kind, p, u, travel, lw, z, col, dbl, flip }: { kind: DTip; p: Vec; u: Vec; travel: Vec; lw: number; z: number; col: string; dbl?: boolean; flip?: boolean }) {
  if (kind === "none") return null;
  const sw = Math.max(lw, 0.75 / z);
  const n = { x: -travel.y, y: travel.x }; // left of the direction of travel
  const s = dbl ? 1.5 : 1;
  const L = (ptToCm(TIP.len[0]) + TIP.len[1] * lw) * s;
  const W = (ptToCm(TIP.half[0]) + TIP.half[1] * lw) * s;
  const Wh = ptToCm(1.6) + 2.5 * lw; // the hook keeps its size
  const head = (q: Vec, key: string) => {
    const nn = { x: -u.y, y: u.x };
    const back = { x: q.x - u.x * L, y: q.y - u.y * L };
    const p1 = { x: back.x + nn.x * W, y: back.y + nn.y * W };
    const p2 = { x: back.x - nn.x * W, y: back.y - nn.y * W };
    const c1 = { x: q.x - u.x * L * 0.3 + nn.x * W * 0.15, y: q.y - u.y * L * 0.3 + nn.y * W * 0.15 };
    const c2 = { x: q.x - u.x * L * 0.3 - nn.x * W * 0.15, y: q.y - u.y * L * 0.3 - nn.y * W * 0.15 };
    return <path key={key} d={`M${p1.x},${p1.y} Q${c1.x},${c1.y} ${q.x},${q.y} Q${c2.x},${c2.y} ${p2.x},${p2.y}`} fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
  };
  if (kind === "arrow") return head(p, "a");
  if (kind === "twohead") return <g>{head(p, "a")}{head({ x: p.x - u.x * L * 0.65, y: p.y - u.y * L * 0.65 }, "b")}</g>;
  if (kind === "bar") {
    const h = (ptToCm(2.6) + 1.5 * lw) * s;
    return <line x1={p.x - n.x * h} y1={p.y - n.y * h} x2={p.x + n.x * h} y2={p.y + n.y * h} stroke={col} strokeWidth={sw} strokeLinecap="round" />;
  }
  // A hook: curls round to the left (to the right when flipped), bulging out
  // past the end; about as tall as an arrowhead is long.
  const r = 0.8 * Wh;
  const f = flip ? -1 : 1;
  const q = { x: p.x + n.x * 2 * r * f, y: p.y + n.y * 2 * r * f };
  const k = 1.33 * r;
  return <path d={`M${p.x},${p.y} C${p.x + u.x * k},${p.y + u.y * k} ${q.x + u.x * k},${q.y + u.y * k} ${q.x},${q.y}`} fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" />;
}
