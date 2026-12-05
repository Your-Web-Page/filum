import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { flushAutosave, loadAutosave, tabsWithChanges, useStore } from "./store";
import { sampleDocument } from "./sample";
import { engine } from "./engine/client";
import { openDroppedFile, openLaunchFiles } from "./lib/actions";
import { setFabricDefaults } from "./lib/geometry";
import { calibratedDefaults } from "./lib/calibration";
import { newObjectDefaults } from "./lib/fabricPresets";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isTauri } from "./lib/platform";

// New objects start from the design's fabric preset, if one is on, and the
// fabric's calibrated numbers on top (Calibrate fabric…).
setFabricDefaults(() => {
  const doc = useStore.getState().doc;
  return newObjectDefaults(doc, calibratedDefaults(doc.fabric));
});

// Restore the last session (when autosave is on), every design in its own
// tab, or open the sample design on first launch. A restored design with
// changes not in a file stays unsaved.
const restored = useStore.getState().prefs.autosave ? loadAutosave() : null;
if (restored) useStore.getState().restoreTabs(restored.tabs, restored.active);
else useStore.setState({ doc: sampleDocument(), saved: true, past: [], future: [] });
// leaving: the last edits go into the autosave (it waits 600 ms after an edit)
window.addEventListener("pagehide", () => void flushAutosave());
window.addEventListener("beforeunload", () => void flushAutosave());
// Desktop: closing the window. With autosave on the design comes back at the
// next start; without it, unsaved changes are asked about first.
if (isTauri)
  void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
    getCurrentWindow().onCloseRequested((e) => {
      // what the autosave couldn't keep (it's off, or the design didn't fit) is asked about
      const kept = flushAutosave();
      const s = useStore.getState();
      // with the autosave off, every design with changes not in a file is asked about
      const lost = tabsWithChanges(s).length;
      if (
        !kept &&
        lost &&
        !confirm(
          `Close Your Embroidery Software without saving? ${lost === 1 ? "One design has changes" : `${lost} designs have changes`} since the last save, and they'll be lost.`,
        )
      )
        e.preventDefault();
    }),
  );
document.documentElement.dataset.theme = useStore.getState().theme;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// A file dropped anywhere opens like one dropped on the canvas (the panels,
// menus and timeline have no drop zone: the window would navigate to the file).
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
});
window.addEventListener("drop", (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (!f || e.defaultPrevented) return;
  e.preventDefault();
  if (!document.querySelector(".backdrop")) void openDroppedFile(f);
});

// Desktop: a file Your Embroidery Software was opened with replaces the restored design.
void openLaunchFiles();

// dev builds, and production builds made with VITE_PERF=1 for profiling
if (import.meta.env.DEV || import.meta.env.VITE_PERF) Object.assign(window, { __store: useStore, __engine: engine });
