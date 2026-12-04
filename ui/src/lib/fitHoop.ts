// Scaling a design down until it fits the frame: the factor that puts the
// design's box inside the hoop's field (a rectangle, a rounded rectangle or an
// oval), with a margin. A design that already fits is left at 100 % — this
// never makes a design bigger. Pure functions.

import type { DesignObject } from "../types";
import { mulMat, objectBounds, scaleAbout, transformObject, translateMat, unionBoxes, type Box, type Mat } from "./geometry";
import { inHoop } from "./materials";

/** The parts of a hoop the fit depends on. */
export interface HoopField {
  width: number;
  height: number;
  radius?: number;
  shape?: "rect" | "oval";
}

export interface FitResult {
  /** 1 when it already fits; otherwise < 1. */
  scale: number;
  /** The scaled box's size, mm. */
  width: number;
  height: number;
}

/** The four corners of a `w × h` box centred in the hoop, `margin` mm out. */
const cornersFit = (hoop: HoopField, w: number, h: number, margin: number) => {
  const x = w / 2 + margin;
  const y = h / 2 + margin;
  const [cx, cy] = [hoop.width / 2, hoop.height / 2];
  return inHoop(hoop, cx - x, cy - y, 1e-6) && inHoop(hoop, cx + x, cy - y, 1e-6) && inHoop(hoop, cx + x, cy + y, 1e-6) && inHoop(hoop, cx - x, cy + y, 1e-6);
};

/**
 * The largest factor up to 1 that puts a `box`-sized design, centred in the
 * hoop, inside its field with `margin` mm to spare. A rounded or oval field
 * takes less than its rectangle, so the corners are what is tested.
 */
export function fitScale(box: Pick<Box, "w" | "h">, hoop: HoopField, margin = 0): FitResult {
  const w = Math.max(0, box.w);
  const h = Math.max(0, box.h);
  if (w <= 1e-6 && h <= 1e-6) return { scale: 1, width: w, height: h };
  if (cornersFit(hoop, w, h, margin)) return { scale: 1, width: w, height: h };
  let lo = 0;
  let hi = 1;
  // 40 halvings get within a millionth of the true factor
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (cornersFit(hoop, w * mid, h * mid, margin)) lo = mid;
    else hi = mid;
  }
  return { scale: lo, width: w * lo, height: h * lo };
}

export interface FitObjectsResult {
  /** The objects with the fit applied (hidden and locked ones as they were). */
  objects: DesignObject[];
  /** The factor used on the paths: 1 when the design only needed centring. */
  scale: number;
  /** Whether anything moved or shrank. */
  moved: boolean;
}

/**
 * A design's objects moved into the hoop: scaled down in proportion when they
 * are too big (never up), then centred. Hidden and locked objects are left as
 * they are and left out of the measurement — they are not sewn, and a lock is
 * a promise. The stitch widths that reach past the paths scale with them
 * (geometry's transformObject), so one pass puts the sewn extent inside.
 */
export function fitObjects(objects: readonly DesignObject[], hoop: HoopField, margin = 0): FitObjectsResult {
  const fits = (o: DesignObject) => o.visible && !o.locked;
  const box = unionBoxes(objects.filter(fits).map(objectBounds));
  if (!box) return { objects: [...objects], scale: 1, moved: false };
  const fitted = fitScale(box, hoop, margin);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = hoop.width / 2 - cx;
  const dy = hoop.height / 2 - cy;
  // a hundredth of a millimetre: anything less is not worth an undo step
  const moved = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01;
  if (fitted.scale >= 0.9999 && !moved) return { objects: [...objects], scale: 1, moved: false };
  const m: Mat = mulMat(translateMat(dx, dy), scaleAbout(fitted.scale, fitted.scale, cx, cy));
  return { objects: objects.map((o) => (fits(o) ? transformObject(o, m) : o)), scale: fitted.scale, moved };
}
