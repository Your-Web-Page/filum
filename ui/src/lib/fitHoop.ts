// Scaling a design down until it fits the frame: the factor that puts the
// design's box inside the hoop's field (a rectangle, a rounded rectangle or an
// oval), with a margin. A design that already fits is left at 100 % — this
// never makes a design bigger. Pure functions.

import type { Box } from "./geometry";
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

/** How much of a hoop a box uses (1: fills it), for a hint or a warning. */
export function hoopUse(box: Pick<Box, "w" | "h">, hoop: HoopField): number {
  const f = fitScale(box, hoop);
  return f.scale >= 1 ? 1 : f.scale;
}
