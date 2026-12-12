# TikZ Editor

A fast figure editor for LaTeX that writes TikZ, made for live-TeXing lecture notes. Labels use the macros from your preamble. It also draws commutative diagrams (written as tikz-cd), and works on its own or inside the [yalatex editor](https://github.com/YuvalAmit2/yalatex).

![A figure in TikZ Editor](docs/images/figure.png)

## Acknowledgements

This editor stands on other people's work and ideas. Huge thanks to:

- **[quiver](https://q.uiver.app)** by [Nathanael Arkor (varkor)](https://github.com/varkor/quiver) for inspiring the diagram editor.
- **[Gilles Castel](https://castel.dev)** for inspiring a lot of my workflow ideas in general.
- **[Dominik Peters](https://tikz.dev)** for websites like [TikZ Editor](https://tikz.dev/editor/) and [tikz.dev](https://tikz.dev/).
- **[Mathcha](https://www.mathcha.io/)** for being the first to show me that this is possible.

## Requirements

- macOS; building needs [Node.js](https://nodejs.org) 20+
- A TeX distribution ([MacTeX](https://tug.org/mactex/) / TeX Live), for labels MathJax can't typeset

## Run it

```bash
npm install
npm run app        # desktop app, with live reload
npm run dist       # release/TikZ Editor.app and a .dmg
npm run dev        # in a browser, at http://localhost:5173
```

`npm run dist` signs ad hoc, so other Macs need right-click → Open the first time. To sign and notarize with an Apple Developer ID:

```bash
APPLE_ID=you@example.com APPLE_APP_SPECIFIC_PASSWORD=… APPLE_TEAM_ID=… \
  npm run dist -- -c.mac.identity="Developer ID Application: Your Name (TEAMID)" -c.mac.notarize=true
```

`bin/tikz-editor path/to/name.tikz` opens a figure (a new file if it doesn't exist).

Settings (⌘,) has the preamble used for labels and a snippet file. With [yalatex](https://github.com/YuvalAmit2/yalatex), use `\usepackage[notes]{yalatex}` and `yalatex/editor/snippets.json`.

## Using figures in LaTeX

Run `npm run install-sty` once, or copy `tex/tikzfig.sty` next to your document. yalatex loads it automatically.

```latex
\usepackage{tikzfig}
...
\tikzfig{torus}            % graphics/torus.tikz, at the size you drew it
\tikzfig[5cm]{torus}       % 5cm wide
\tikzfig[0.4]{torus}       % 0.4\linewidth wide
\tikzfig[height=3cm]{torus}
\tikzfig[scale=1.5]{torus}
\tikzfig[caption={A torus}, label=fig:torus]{torus}
\tikzfig[inline]{torus}    % in the line, not centred
```

**Copy** gives a plain `tikzpicture` to paste instead.

## Keys

| | |
|---|---|
| Space | Select |
| L P B S R N E D T F X | Line, Polyline, Curve, Sketch, Rectangle, Polygon, Ellipse, Dot, Text, Fill, Trim |
| - . _ | Dashed, dotted, solid |
| 1–7 | Line thickness |
| ⌥1–⌥9 | Style presets |
| G | Grid snapping |
| ⇧T | Label the selection |
| Shift / Alt (while drawing) | Symmetry |
| Double-click a shape | Edit its points |
| ⇧H ⇧V ⇧R | Flip, rotate 90° |
| ⌘G ⇧⌘G | Group, ungroup |
| ⌘] ⌘[ | Front, back |
| ⇧⌘H | Hide (left out of the TikZ) |
| ⌘D | Duplicate; again after a move repeats the move |
| ⌘K | Command palette |
| ⌘Enter | Save and go back |
| ⌘0 / ⇧1 | True size / fit |

Tool keys can be changed with `"toolKeys": { "curve": "K" }` in `~/Library/Application Support/TikZ Editor/settings.json`.

Labels are math by default; one containing `$…$` is text.

## Other features

- **Diagram** (toolbar): a commutative diagram on a grid, saved as `.diag` and inserted with `\tikzfig` like a figure. Drag from a cell's middle to another cell for an arrow, or from its edge to move it.
- **Pieces:** double-click a side of a shape, or use Pieces in the style panel, to style part of it.
- **Show height** (right-click two crossing lines): the one behind gets a gap, for knots and braids.
- **Dots hold their lines:** moving a dot moves the line ends on it. ⌘-drag moves it alone.
- In ⌘K: **Plot a function** (`y = sin(2x), -pi, pi`) and **Blend** (curves evenly between two).

![A commutative diagram in TikZ Editor](docs/images/diagram.png)

## Development

```bash
npm test                     # unit tests (needs pdflatex)
npx playwright install chromium   # or set CHROME_PATH to your Chrome
npm run test:e2e             # UI tests (browser)
npm run test:app             # desktop app tests
npm run test:packaged        # the same, on the app npm run dist made
npm run typecheck
```

See [docs/design.md](docs/design.md) for the design.

## License

MIT. See [LICENSE](LICENSE).
