// Labels on the canvas: MathJax 4 (TeX → SVG) in its Latin Modern font, with
// the macros of the user's preamble (and the packages and files it loads
// from their own folders), as in yalatex-editor's math preview. This is the
// label the canvas shows; the PDF (the document's own font) may look a little
// different. A label MathJax can't typeset is compiled with pdflatex instead
// (labels/render.ts).
// MathJax and the font are files in dist/ (see vite.config.ts), not a CDN.
const root = (dir: string) => new URL(`./${dir}`, document.baseURI).href;
import { call } from "../api/client";
import { hasMathDelimiters } from "./mode";
import type { LabelObj } from "../model/types";

let ready: Promise<any> | null = null;
let MJ: any = null;
const listeners = new Set<() => void>();
let version = 0;

export const previewStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  version: () => version,
};
function changed() {
  version++;
  listeners.forEach((l) => l());
}

function load(): Promise<any> {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    (window as any).MathJax = {
      loader: {
        paths: { mathjax: root("mathjax"), "mathjax-modern": root("mathjax-modern") },
        load: ["[tex]/mathtools", "[tex]/boldsymbol", "[tex]/textmacros", "[tex]/extpfeil", "[tex]/centernot", "[tex]/cancel", "[tex]/color"],
      },
      tex: {
        // Without noundefined, an unknown macro is an error (so the label is
        // compiled with the preamble instead of showing the macro in red).
        packages: { "[+]": ["mathtools", "boldsymbol", "textmacros", "extpfeil", "centernot", "cancel", "color"], "[-]": ["noundefined"] },
        macros: { bm: ["\\boldsymbol{#1}", 1] },
      },
      // One <svg> per label: no breaking of in-line formulas into pieces.
      output: { font: "mathjax-modern", linebreaks: { inline: false } },
      svg: { fontCache: "none" },
      options: {
        enableMenu: false, enableAssistiveMml: false, enableEnrichment: false, enableSpeech: false,
        enableBraille: false, enableExplorer: false, enableComplexity: false,
      },
      startup: {
        typeset: false,
        async ready() {
          const M = (window as any).MathJax;
          M.startup.defaultReady();
          // Load every glyph range of the font now, so tex2svg never has to
          // wait for one (it's synchronous and would fail instead).
          try { await M.startup.document.outputJax.font.loadDynamicFiles(); } catch { /* render what we can */ }
          resolve(M);
        },
      },
    };
    const s = document.createElement("script");
    s.src = `${root("mathjax")}/tex-svg-nofont.js`;
    s.onerror = () => reject(new Error("MathJax failed to load"));
    document.head.appendChild(s);
  });
  ready.then(async (m) => {
    MJ = m;
    await loadMacros();
    cache.clear();
    changed();
  }).catch(() => {});
  return ready;
}

/** The macro definitions in a .tex text that MathJax understands. */
export function macroDefinitions(tex: string): string[] {
  const t = tex.replace(/(^|[^\\])%.*$/gm, "$1");
  const out: string[] = [];
  const re = /\\((?:(?:re)?new|provide)command\*?|DeclareMathOperator\*?|def|let)(?![A-Za-z])/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const kind = m[1];
    let i = m.index + m[0].length;
    const ws = () => { while (/\s/.test(t[i] ?? "")) i++; };
    const group = (open: string) => {
      ws();
      if (t[i] !== open) return false;
      const close = open === "{" ? "}" : "]";
      let depth = 0;
      for (; i < t.length; i++) {
        if (t[i] === "\\") { i++; continue; }
        if (t[i] === open) depth++;
        else if (t[i] === close && --depth === 0) { i++; return true; }
      }
      return true;
    };
    const csname = () => { ws(); const n = t.slice(i).match(/^\\(?:[A-Za-z@]+|.)/); if (!n) return false; i += n[0].length; return true; };
    let ok = false;
    if (kind === "let") ok = csname() && (ws(), t[i] === "=" ? (i++, true) : true) && csname();
    else if (kind === "def") {
      ok = csname();
      while (ok && i < t.length && t[i] !== "{") i++;
      ok = ok && group("{");
    } else if (kind.startsWith("DeclareMathOperator")) ok = (group("{") || csname()) && group("{");
    else {
      ok = group("{") || csname();
      if (ok) { group("["); group("["); ok = group("{"); }
    }
    if (!ok) continue;
    out.push(t.slice(m.index, i).replace(/^\\(?:(?:re)?new|provide)command/, "\\renewcommand"));
    re.lastIndex = i;
  }
  return out;
}

let macrosKey: string | null = null;
/** Define the preamble's macros (again when the preamble changes). */
export async function loadMacros() {
  if (!MJ) return;
  let text = "";
  try {
    text = await call<string>("previewMacros", {});
  } catch {
    return;
  }
  if (text === macrosKey) return;
  macrosKey = text;
  try {
    const opts = MJ.startup.document.inputJax[0].parseOptions;
    for (const name of ["new-Command", "new-Environment", "new-Delimiter"]) opts.handlers.retrieve(name)?.map?.clear?.();
  } catch { /* another MathJax layout */ }
  for (const d of macroDefinitions(text)) {
    try { MJ.tex2svg(d, { display: false }); } catch { /* MathJax can't do this one */ }
  }
  cache.clear();
  changed();
}

export interface Preview {
  /** The <svg> MathJax made, and its size in em (depth below the baseline included). */
  svg: string;
  viewBox: string;
  w: number;
  h: number;
  /** The ink's box in viewBox units (x, y down, width, height), when known. */
  ink?: [number, number, number, number];
}

/** A label's TeX as MathJax takes it: math as it is, text in \text{…}. */
export function previewTeX(text: string, textMode: boolean): string {
  const t = text.trim();
  if (!t) return "";
  if (!textMode && !hasMathDelimiters(t)) return t.replace(/\\\\/g, "\\\\ ");
  // Text with $…$ in it.
  let out = "";
  const parts = t.split(/(?<!\\)\$/);
  parts.forEach((p, i) => {
    if (i % 2) out += p;
    else if (p) out += `\\text{${p.replace(/\\\\/g, " ")}}`;
  });
  return out;
}

const cache = new Map<string, Preview | null>();
/** The last preview that worked, per label (shown while the text is half typed). */
const lastGood = new Map<string, Preview>();

/** A MathJax rendering of the label, now (null until MathJax has loaded, or
 *  if the TeX doesn't render; then the last one that did, for this label). */
export function labelPreview(o: LabelObj): Preview | null {
  if (!MJ) {
    void load();
    return lastGood.get(o.id) ?? null;
  }
  const p = mathjaxLabel(o);
  return p ?? lastGood.get(o.id) ?? null;
}

/** MathJax's rendering of exactly this label: undefined while MathJax loads,
 *  null if it can't typeset the TeX. */
export function mathjaxLabel(o: LabelObj): Preview | null | undefined {
  if (!MJ) {
    void load();
    return undefined;
  }
  const tex = previewTeX(o.text, o.textMode);
  if (!tex) return null;
  let p = cache.get(tex);
  if (p === undefined) {
    p = null;
    try {
      const node: HTMLElement = MJ.tex2svg(tex, { display: false });
      const svg = node.querySelector("svg");
      if (svg && !node.querySelector("[data-mjx-error]") && !node.querySelector("merror, [data-mml-node='merror']")) {
        // MathJax draws a fraction's rule 0.1em past its numerator and
        // denominator on each side, TeX less (measured against pdflatex:
        // 0.08em less each side matches).
        for (const r of node.querySelectorAll('g[data-mml-node="mfrac"] > rect')) {
          const w = Number(r.getAttribute("width"));
          if (w > 160) {
            r.setAttribute("x", String(Number(r.getAttribute("x") ?? 0) + 80));
            r.setAttribute("width", String(w - 160));
          }
        }
        const vb = svg.getAttribute("viewBox")!.split(/\s+/).map(Number);
        p = { svg: svg.innerHTML, viewBox: vb.join(" "), w: vb[2] / 1000, h: vb[3] / 1000, ink: inkOf(svg) };
      }
    } catch {
      p = null;
    }
    cache.set(tex, p);
  }
  if (p) lastGood.set(o.id, p);
  return p;
}

/** Where the ink of a MathJax <svg> is (its viewBox units), measured in
 *  the page: the compiled label's box is its ink too. */
function inkOf(svg: SVGSVGElement): [number, number, number, number] | undefined {
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden";
  box.appendChild(svg.cloneNode(true));
  document.body.appendChild(box);
  try {
    const b = (box.firstChild as SVGSVGElement).getBBox();
    return b.width > 0 && b.height > 0 ? [b.x, b.y, b.width, b.height] : undefined;
  } catch {
    return undefined;
  } finally {
    box.remove();
  }
}

/** Start loading MathJax (in the background, at startup). */
export const warmUpMathJax = () => void load().catch(() => {});

const FONT_SCALE: Record<string, number> = { "\\tiny": 0.5, "\\scriptsize": 0.7, "\\footnotesize": 0.8, "\\small": 0.9, "": 1, "\\large": 1.2, "\\Large": 1.44, "\\LARGE": 1.728 };
/** 1em of a label in cm (the document's size and the label's font size). */
export function emCm(documentClass: string, font: string): number {
  const m = documentClass.match(/\[([^\]]*)\]/);
  const pt = parseFloat(m?.[1].match(/(\d+(?:\.\d+)?)pt/)?.[1] ?? "10");
  return ((pt * (FONT_SCALE[font] ?? 1)) / 72.27) * 2.54;
}
