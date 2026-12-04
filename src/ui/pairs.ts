// Pairs in LaTeX source: { } ( ) [ ] \{ \} \( \) \[ \] $ $ `` '' and
// \begin{x} \end{x}. Finding a delimiter's partner, for deleting both at once.
// Pure (strings in, offsets out) so it's unit tested.

export type Kind = "brace" | "paren" | "brack" | "ebrace" | "eparen" | "ebrack" | "dollar" | "quote";
export interface Tok { kind: Kind; open: boolean; from: number; to: number }

const PLAIN: Record<string, [Kind, boolean]> = { "{": ["brace", true], "}": ["brace", false], "(": ["paren", true], ")": ["paren", false], "[": ["brack", true], "]": ["brack", false] };
const ESC: Record<string, [Kind, boolean]> = { "{": ["ebrace", true], "}": ["ebrace", false], "(": ["eparen", true], ")": ["eparen", false], "[": ["ebrack", true], "]": ["ebrack", false] };

/** How far a partner may be: ( ) [ ] `` '' stay on their line; the rest may span lines. */
const REACH: Record<Kind, number> = { brace: 10000, paren: 0, brack: 0, ebrace: 4000, eparen: 10000, ebrack: 10000, dollar: 0, quote: 0 };

/** Bracket tokens of text[from, to), skipping comments and escaped characters (\\, \%, \$ …). */
export function tokens(text: string, from: number, to: number): Tok[] {
  const out: Tok[] = [];
  for (let i = from; i < to; i++) {
    const c = text[i];
    if (c === "\\") {
      const n = text[i + 1];
      if (n && ESC[n]) out.push({ kind: ESC[n][0], open: ESC[n][1], from: i, to: i + 2 });
      i++;
      continue;
    }
    if (c === "%") { const e = text.indexOf("\n", i); if (e < 0) break; i = e; continue; }
    if (PLAIN[c]) out.push({ kind: PLAIN[c][0], open: PLAIN[c][1], from: i, to: i + 1 });
  }
  return out;
}

const lineStart = (t: string, p: number) => t.lastIndexOf("\n", p - 1) + 1;
const lineEnd = (t: string, p: number) => { const e = t.indexOf("\n", p); return e < 0 ? t.length : e; };

/** Odd number of backslashes right before p: the character at p is escaped. */
export const escapedAt = (t: string, p: number) => { let n = 0; while (p - 1 - n >= 0 && t[p - 1 - n] === "\\") n++; return n % 2 === 1; };

/** Unescaped $ on the line before p (comments ignored): odd means p is in inline math. */
function dollarsBefore(t: string, p: number): number[] {
  const out: number[] = [];
  for (let i = lineStart(t, p); i < p; i++) {
    const c = t[i];
    if (c === "\\") { i++; continue; }
    if (c === "%") break;
    if (c === "$") out.push(i);
  }
  return out;
}

/** The delimiter that ends right at p (the one Backspace would hit), if any. */
export function tokenEndingAt(t: string, p: number): Tok | null {
  if (p <= 0) return null;
  const c = t[p - 1];
  if (c === "$" && !escapedAt(t, p - 1)) {
    const before = dollarsBefore(t, p - 1);
    return { kind: "dollar", open: before.length % 2 === 0, from: p - 1, to: p };
  }
  if (t.slice(p - 2, p) === "``") return { kind: "quote", open: true, from: p - 2, to: p };
  if (t.slice(p - 2, p) === "''") return { kind: "quote", open: false, from: p - 2, to: p };
  if (p >= 2 && t[p - 2] === "\\" && ESC[c] && escapedAt(t, p - 1)) return { kind: ESC[c][0], open: ESC[c][1], from: p - 2, to: p };
  if (PLAIN[c] && !escapedAt(t, p - 1)) return { kind: PLAIN[c][0], open: PLAIN[c][1], from: p - 1, to: p };
  return null;
}

/** The partner of a delimiter token, or null if it has none (within reach). */
export function partner(t: string, tok: Tok): Tok | null {
  if (tok.kind === "dollar") {
    if (tok.open) {
      for (let i = tok.to; i < lineEnd(t, tok.to); i++) {
        if (t[i] === "\\") { i++; continue; }
        if (t[i] === "%") return null;
        if (t[i] === "$") return { kind: "dollar", open: false, from: i, to: i + 1 };
      }
      return null;
    }
    const ds = dollarsBefore(t, tok.from);
    const i = ds[ds.length - 1];
    return i == null ? null : { kind: "dollar", open: true, from: i, to: i + 1 };
  }
  if (tok.kind === "quote") {
    if (tok.open) { const i = t.slice(tok.to, lineEnd(t, tok.to)).indexOf("''"); return i < 0 ? null : { kind: "quote", open: false, from: tok.to + i, to: tok.to + i + 2 }; }
    const s = lineStart(t, tok.from);
    const i = t.slice(s, tok.from).lastIndexOf("``");
    return i < 0 ? null : { kind: "quote", open: true, from: s + i, to: s + i + 2 };
  }
  const reach = REACH[tok.kind];
  if (tok.open) {
    const end = reach ? Math.min(t.length, tok.to + reach) : lineEnd(t, tok.to);
    let depth = 0;
    for (const k of tokens(t, tok.to, end)) {
      if (k.kind !== tok.kind) continue;
      if (k.open) depth++;
      else if (depth-- === 0) return k;
    }
    return null;
  }
  // A closer: scan forward from a line start before it, keeping a stack of openers.
  const start = reach ? lineStart(t, Math.max(0, tok.from - reach)) : lineStart(t, tok.from);
  const stack: Tok[] = [];
  for (const k of tokens(t, start, tok.from)) {
    if (k.kind !== tok.kind) continue;
    if (k.open) stack.push(k);
    else stack.pop();
  }
  return stack.pop() ?? null;
}

/**
 * Backspace at p deleting a delimiter and its partner: the ranges to delete
 * (padding spaces we added, "( x )", go too), or null for a plain backspace.
 */
export function pairedDelete(t: string, p: number): { from: number; to: number }[] | null {
  // An empty padded pair, "( | )": the padding goes, the pair stays: (|).
  if (t[p - 1] === " " && t[p] === " ") {
    const open = tokenEndingAt(t, p - 1);
    if (open?.open) {
      const close = partner(t, open);
      if (close && close.from === p + 1) return [{ from: p - 1, to: p + 1 }];
    }
  }
  // \begin{x}| or \end{x}|: that line's command and its partner's.
  const env = envDelete(t, p);
  if (env) return env;
  const tok = tokenEndingAt(t, p);
  if (!tok) return null;
  const other = partner(t, tok);
  if (!other) return null;
  const [a, b] = tok.open ? [tok, other] : [other, tok];
  // Padding inside the pair goes too.
  const padded = t[a.to] === " " && t[b.from - 1] === " " && b.from - a.to >= 2;
  return padded ? [{ from: a.from, to: a.to + 1 }, { from: b.from - 1, to: b.to }] : [{ from: a.from, to: a.to }, { from: b.from, to: b.to }];
}

// ------------------------------------------------------------------ environments

const ENV_RE = /\\(begin|end)\s*\{([^}]+)\}/g;

/** The matching \begin/\end of the one at [from, to). */
export function envPartner(t: string, from: number, to: number): { from: number; to: number } | null {
  const m = t.slice(from, to).match(/^\\(begin|end)\s*\{([^}]+)\}$/);
  if (!m) return null;
  const name = m[2];
  if (m[1] === "begin") {
    ENV_RE.lastIndex = to;
    let depth = 0;
    for (let x = ENV_RE.exec(t); x; x = ENV_RE.exec(t)) {
      if (x[2] !== name) continue;
      if (x[1] === "begin") depth++;
      else if (depth-- === 0) return { from: x.index, to: x.index + x[0].length };
    }
    return null;
  }
  const stack: { from: number; to: number }[] = [];
  ENV_RE.lastIndex = Math.max(0, from - 200000);
  for (let x = ENV_RE.exec(t); x && x.index < from; x = ENV_RE.exec(t)) {
    if (x[2] !== name) continue;
    if (x[1] === "begin") stack.push({ from: x.index, to: x.index + x[0].length });
    else stack.pop();
  }
  return stack.pop() ?? null;
}

/** A range widened to its whole line (and line break) when nothing else is on that line. */
export function wholeLineIfAlone(t: string, r: { from: number; to: number }): { from: number; to: number } {
  const s = lineStart(t, r.from), e = lineEnd(t, r.to);
  if (t.slice(s, r.from).trim() || t.slice(r.to, e).trim()) return r;
  return e < t.length ? { from: s, to: e + 1 } : { from: Math.max(0, s - 1), to: e };
}

function envDelete(t: string, p: number): { from: number; to: number }[] | null {
  const before = t.slice(Math.max(0, p - 100), p).match(/\\(begin|end)\s*\{[^}]+\}$/);
  if (!before) return null;
  const from = p - before[0].length;
  const other = envPartner(t, from, p);
  if (!other) return null;
  return [wholeLineIfAlone(t, { from, to: p }), wholeLineIfAlone(t, other)].sort((a, b) => a.from - b.from);
}

/** \begin{…}/\end{…} commands lying wholly inside [from, to). */
export function envTokensIn(t: string, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const re = new RegExp(ENV_RE.source, "g");
  re.lastIndex = Math.max(0, from);
  for (let x = re.exec(t); x && x.index < to; x = re.exec(t)) if (x.index + x[0].length <= to) out.push({ from: x.index, to: x.index + x[0].length });
  return out;
}
