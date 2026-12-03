// Zooming the editor canvas: the + / − keys, fitting, and the steps of the
// zoom menu (the bottom bar's zoom button and View menu share them). Zoom is
// a factor of the size the design will be sewn ("actual size": true once the
// screen is calibrated, lib/screen.ts); 100% is actual size.

import { useStore } from "../store";
import { pxPerMm } from "./screen";
import { canvasSize, zoomAt } from "./view";

/** Fit the hoop, the design, or zoom to a factor of actual size (the canvas does it: canvas/Canvas.tsx). */
export const fit = (what: "hoop" | "design" | number = "hoop") => window.dispatchEvent(new CustomEvent("filum:fit", { detail: what }));

/** The zoom menu's steps (factors of actual size): doubling from actual size, after the NOVAstitch Designer fork. */
export const ZOOM_STEPS = [0.5, 1, 2, 4, 6] as const;

/** One press of + zooms in this much; − zooms out as much. */
export const KEY_ZOOM = 1.25;

/** Zoom around the middle of the canvas. */
export function zoomBy(f: number) {
  const s = useStore.getState();
  const size = canvasSize();
  if (size) s.setView(zoomAt(s.view, f, size.w / 2, size.h / 2));
}

/** The view's zoom (px per mm) as a factor of actual size, with the screen's calibration (device px per mm). */
export const actualZoom = (scale: number, calibrated: number | undefined) => scale / pxPerMm(calibrated);

/** A zoom factor for showing: 1 is "100%". */
export const zoomPercent = (z: number) => `${Math.round(z * 100)}%`;

/** Whether the zoom is at this step (within the rounding of the readout). */
export const atStep = (z: number, step: number) => Math.abs(z / step - 1) < 0.01;
