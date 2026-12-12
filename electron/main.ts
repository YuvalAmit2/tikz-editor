// Electron main process: one window, the backend API over IPC.
import { app, BrowserWindow, dialog, ipcMain, Menu, type MenuItemConstructorOptions } from "electron";
import path from "node:path";
import { execFile } from "node:child_process";
import { createApi, defaultDataDir } from "../server/api.ts";

const devUrl = process.env.VITE_DEV_SERVER_URL;
app.setName("TikZ Editor");
// One data folder for the app, dev mode and yalatex-editor's embedded copy
// (defaultDataDir: "TikZ Editor"; tests can choose another with TIKZ_EDITOR_HOME).
app.setPath("userData", defaultDataDir());
// Opened from the Dock or another app (yalatex-editor), the PATH is the bare
// system one, without TeX: every text label would fail to compile.
{
  const have = (process.env.PATH ?? "").split(":").filter(Boolean);
  const extra = ["/Library/TeX/texbin", "/opt/homebrew/bin", "/usr/local/bin"].filter((d) => !have.includes(d));
  process.env.PATH = [...have, ...extra].join(":");
}

/** A .tikz or .diag path passed on the command line (`tikz-editor graphics/torus.tikz`). */
function fileFromArgv(argv: string[], cwd: string): string | null {
  const f = argv.slice(1).find((a) => a.endsWith(".tikz") || a.endsWith(".diag"));
  return f ? path.resolve(cwd, f) : null;
}

/** The app that opened the figure (bundle id, from the launcher): ⌘Enter goes back to it. */
function returnFromArgv(argv: string[]): string | null {
  const a = argv.find((x) => x.startsWith("--return-to="));
  return a ? a.slice("--return-to=".length) : null;
}
let returnTo: string | null = returnFromArgv(process.argv);

let win: BrowserWindow | null = null;
/** Set once the page has dealt with its tabs' changes: the window may close. */
let mayClose = false;

/** The menu: the usual ones, with File → New Tab (⌘T) and Close Tab (⌘W)
 *  handled by the page (which asks about unsaved changes). */
function setMenu() {
  const send = (what: string) => () => win?.webContents.send("menu", what);
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Tab", accelerator: "CmdOrCtrl+T", click: send("new-tab") },
        { label: "Close Tab", accelerator: "CmdOrCtrl+W", click: send("close-tab") },
        { type: "separator" },
        { label: "Next Tab", accelerator: "Ctrl+Tab", click: send("next-tab") },
        { label: "Previous Tab", accelerator: "Ctrl+Shift+Tab", click: send("prev-tab") },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const HIDDEN = process.env.TIKZ_EDITOR_HIDDEN === "1";

async function createWindow() {
  if (HIDDEN) app.dock?.hide();
  // Unpackaged runs (bin/tikz-editor) would show Electron's icon in the Dock.
  else if (!app.isPackaged) app.dock?.setIcon(path.join(__dirname, "..", "build-app", "icon.png"));
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: "TikZ Editor",
    backgroundColor: "#ffffff",
    // TIKZ_EDITOR_HIDDEN=1 (the app tests): never shown, so tests don't pop up
    // over what you're doing.
    show: !HIDDEN,
    webPreferences: {
      backgroundThrottling: !HIDDEN,
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // The close button: the page asks about each tab with changes first.
  win.on("close", (e) => {
    if (mayClose) return;
    e.preventDefault();
    // Shown first: it may ask about unsaved changes (e.g. ⌘Q while hidden).
    if (!HIDDEN) {
      if (process.platform === "darwin") app.show();
      win?.show();
    }
    win?.webContents.send("menu", "close-window");
  });
  if (devUrl) await win.loadURL(devUrl);
  else await win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv, cwd) => {
    const f = fileFromArgv(argv, cwd);
    returnTo = returnFromArgv(argv) ?? returnTo;
    if (win) {
      if (win.isMinimized()) win.restore();
      if (!HIDDEN) {
        app.show?.();
        win.show();
        win.focus();
      }
      if (f) win.webContents.send("open-file", f);
    }
  });

  app.whenReady().then(async () => {
    const handle = createApi({
      dataDir: defaultDataDir(),
      startupFile: fileFromArgv(process.argv, process.cwd()),
      async showSaveDialog(defaultPath) {
        const r = await dialog.showSaveDialog(win!, {
          defaultPath,
          filters: defaultPath?.endsWith(".diag") ? [{ name: "Diagram", extensions: ["diag"] }] : [{ name: "TikZ figure", extensions: ["tikz"] }],
        });
        return r.canceled ? null : (r.filePath ?? null);
      },
      async capture() {
        const img = await win?.webContents.capturePage();
        return img ? img.toPNG() : null;
      },
      async showOpenDialog() {
        const r = await dialog.showOpenDialog(win!, {
          properties: ["openFile"],
          filters: [{ name: "TikZ figure or diagram", extensions: ["tikz", "diag"] }],
        });
        return r.canceled ? null : r.filePaths[0];
      },
    });
    ipcMain.handle("api", (_e, method: string, params: unknown) => handle(method, params));
    // "Save and go back": hide the app (macOS returns focus to the previous
    // app, e.g. VS Code) but keep it running, so the next figure opens instantly.
    ipcMain.on("hide", () => {
      if (process.platform === "darwin") {
        app.hide();
        // Hiding alone gives focus to whichever app macOS picks; go back to
        // the one that opened the figure.
        if (returnTo) execFile("open", ["-b", returnTo], () => {});
      }
      else win?.minimize();
    });
    ipcMain.on("close-window", () => {
      mayClose = true;
      win?.close();
    });
    setMenu();
    await createWindow();
  });

  app.on("window-all-closed", () => app.quit());
}
