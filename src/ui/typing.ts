// Typing in the label editor, as in the LaTeX editor (yalatex-editor):
//   $ ( [ { \{ \( \[   close as you type, and wrap a selection;
//   a space typed right after a new pair pads it on both sides ($ | $);
//   typing the closer, or Tab, steps out of it;
//   ^ and _ in math put in {} (Tab or } steps out);
//   Backspace on a delimiter deletes its partner too (on ^{ or _{ just the braces);
//   ⇧⌫ deletes one character.
import { monaco } from "./monaco";
import { hasMathDelimiters } from "../labels/mode";
import { store } from "../store";
import type { LabelObj } from "../model/types";
import { escapedAt, pairedDelete } from "./pairs";

type Ed = monaco.editor.IStandaloneCodeEditor;

const CLOSE: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
/** A pair is only made when what follows is blank or one of these. */
const BEFORE = " \t)]}:;>$,.=+-*/^_&|\\'";

/** Odd number of unescaped $ before the cursor on this line. */
export function insideInlineMath(lineBefore: string): boolean {
  let n = 0;
  for (let i = 0; i < lineBefore.length; i++) {
    const c = lineBefore[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "%") break;
    if (c === "$") n++;
  }
  return n % 2 === 1;
}

/** Is the cursor in math? (A label with no $ is all math, unless it is in text mode.) */
function inMath(text: string, lineBefore: string): boolean {
  const o = store.objById(store.get().editingLabel ?? "") as LabelObj | undefined;
  if (o && !o.textMode && !hasMathDelimiters(text)) return true;
  return insideInlineMath(lineBefore);
}

export function installTyping(editor: Ed) {
  const closers = editor.createDecorationsCollection([]);
  const overCloser = editor.createContextKey<boolean>("tikzOverCloser", false);
  const closerAhead = editor.createContextKey<boolean>("tikzCloserAhead", false);
  /** Where a pair was just made (and the version of the text then): a space typed there pads it. */
  let fresh: { pos: monaco.IPosition; version: number } | null = null;

  const model = () => editor.getModel()!;
  const offset = (p: monaco.IPosition) => model().getOffsetAt(p);
  const at = (o: number) => model().getPositionAt(o);

  const track = (from: number, to: number) => {
    const r = monaco.Range.fromPositions(at(from), at(to));
    closers.append([{ range: r, options: { stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } }]);
  };
  /** The tracked closer starting at offset o (not deleted). */
  const closerAt = (o: number) => closers.getRanges().find((r) => !r.isEmpty() && offset(r.getStartPosition()) === o) ?? null;

  const edit = (from: number, to: number, text: string, cursor: number, select?: [number, number]) => {
    editor.pushUndoStop();
    const a = at(from);
    const b = at(to);
    editor.executeEdits("typing", [{ range: monaco.Range.fromPositions(a, b), text, forceMoveMarkers: true }]);
    const s = select ?? [cursor, cursor];
    editor.setSelection(monaco.Range.fromPositions(at(s[0]), at(s[1])));
    editor.pushUndoStop();
  };

  /** Make a pair at the cursor (or around the selection). */
  const makePair = (open: string, close: string, pad = true) => {
    const sel = editor.getSelection()!;
    const from = offset(sel.getStartPosition());
    const to = offset(sel.getEndPosition());
    const inner = model().getValueInRange(sel);
    edit(from, to, open + inner + close, 0, [from + open.length, from + open.length + inner.length]);
    track(from + open.length + inner.length, from + open.length + inner.length + close.length);
    fresh = !inner && pad ? { pos: at(from + open.length), version: model().getVersionId() } : null;
  };

  const refresh = () => {
    const p = editor.getPosition();
    if (!p) return;
    const o = offset(p);
    const line = model().getLineContent(p.lineNumber);
    const ahead = line.slice(p.column - 1);
    overCloser.set(!!closerAt(o) || (ahead.startsWith(" ") && !!closerAt(o + 1)));
    closerAhead.set(/^ ?(\\[)\]}]|\$\$|''|[)\]}$])/.test(ahead));
  };
  editor.onDidChangeCursorPosition(refresh);
  editor.onDidChangeModelContent(refresh);

  const stepOut = () => {
    const o = offset(editor.getPosition()!);
    let r = closerAt(o);
    if (!r && model().getValueInRange(monaco.Range.fromPositions(at(o), at(o + 1))) === " ") {
      r = closerAt(o + 1);
    }
    if (r) {
      const end = offset(r.getEndPosition());
      editor.setPosition(at(end));
      return;
    }
    const line = model().getLineContent(editor.getPosition()!.lineNumber);
    const m = line.slice(editor.getPosition()!.column - 1).match(/^ ?(\\[)\]}]|\$\$|''|[)\]}$])/);
    if (m) editor.setPosition(at(o + m[0].length));
  };
  editor.addCommand(monaco.KeyCode.Tab, stepOut, "tikzOverCloser && !suggestWidgetVisible");
  editor.addCommand(monaco.KeyCode.Tab, stepOut, "tikzCloserAhead && !inSnippetMode && !suggestWidgetVisible && !editorReadonly");

  editor.onKeyDown((e) => {
    const ev = e.browserEvent;
    if (ev.isComposing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (editor.getOption(monaco.editor.EditorOption.readOnly) || editor.getSelections()!.length !== 1) return;
    const taken = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const sel = editor.getSelection()!;
    const p = sel.getStartPosition();
    const from = offset(p);
    const to = offset(sel.getEndPosition());
    const text = model().getValue();
    const line = model().getLineContent(p.lineNumber);
    const before = line.slice(0, p.column - 1);
    const after = line.slice(sel.getEndPosition().column - 1);
    const key = ev.key;
    const empty = sel.isEmpty();

    if (key === "Backspace") {
      if (ev.shiftKey || !empty) return;
      // ^{ and _{ : the braces go, the ^ stays (and an empty ^{} loses just the braces).
      const del = pairedDelete(text, from);
      if (!del) return;
      taken();
      editor.pushUndoStop();
      editor.executeEdits(
        "typing",
        [...del].reverse().map((d) => ({ range: monaco.Range.fromPositions(at(d.from), at(d.to)), text: "" })),
      );
      editor.pushUndoStop();
      return;
    }

    if (key === " " && empty && fresh && fresh.pos.lineNumber === p.lineNumber && fresh.pos.column === p.column && fresh.version === model().getVersionId()) {
      // Space right after a new pair: room on both sides.
      taken();
      edit(from, to, "  ", from + 1);
      fresh = null;
      return;
    }

    if (key === "$") {
      if (escapedAt(text, from)) return;
      if (!empty) return taken(), makePair("$", "$");
      // A closer we made: step over it ($ | $ too).
      const c = closerAt(from) ?? (after.startsWith(" ") ? closerAt(from + 1) : null);
      if (c && model().getValueInRange(c) === "$") return taken(), editor.setPosition(c.getEndPosition());
      // $|$ and another $: display math, $$|$$.
      if (before.endsWith("$") && !before.endsWith("\\$") && after.startsWith("$") && closerAt(from)) {
        taken();
        const open = from - 1;
        edit(open, from + 1, "$$$$", 0, [open + 2, open + 2]);
        closers.clear();
        track(open + 2, open + 4);
        fresh = null;
        return;
      }
      if (insideInlineMath(before)) return;
      if (/^\w/.test(after)) return;
      return taken(), makePair("$", "$");
    }

    if (key === ")" || key === "]" || key === "}") {
      if (!empty) return;
      const c = closerAt(from) ?? (after.startsWith(" ") ? closerAt(from + 1) : null);
      if (c && model().getValueInRange(c) === key) return taken(), editor.setPosition(c.getEndPosition());
      return;
    }

    if (key === "(" || key === "[" || key === "{") {
      const close = CLOSE[key];
      if (!empty) return taken(), makePair(key, close);
      if (escapedAt(text, from)) {
        // \{ \[ \( : the escaped partner.
        return taken(), makePair(key, "\\" + close);
      }
      if (after !== "" && !BEFORE.includes(after[0])) return;
      return taken(), makePair(key, close);
    }

    if ((key === "^" || key === "_") && empty) {
      if (escapedAt(text, from) || after.startsWith("{") || !inMath(text, before)) return;
      taken();
      edit(from, to, key + "{}", from + 2);
      track(from + 2, from + 3);
      fresh = null;
      return;
    }

    if (key === '"' && empty && !escapedAt(text, from) && !inMath(text, before)) {
      if (after.startsWith("''")) return taken(), editor.setPosition(at(from + 2));
      taken();
      edit(from, to, "``''", from + 2);
      track(from + 2, from + 4);
      fresh = null;
    }
  });
}
