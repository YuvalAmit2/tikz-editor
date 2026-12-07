import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./ui/App";
import { store } from "./store";
import { labelBox } from "./labels/render";
import { openPath } from "./actions";

// Exposed for UI tests.
(window as any).__store = store;
(window as any).__labelBox = labelBox;
(window as any).__openPath = openPath;

createRoot(document.getElementById("root")!).render(<App />);
