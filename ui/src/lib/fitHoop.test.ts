// Fitting a design in the hoop (npm run test:match fitHoop): the factor, the
// rounded and oval fields, and never growing a design.

import type { DesignObject } from "../types";
import { objectBounds } from "./geometry";
import { fitObjects, fitScale } from "./fitHoop";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};
const near = (a: number, b: number, tol = 0.001) => Math.abs(a - b) <= tol;

const rect = { width: 100, height: 100 };

// a box twice the hoop
const big = fitScale({ w: 200, h: 100 }, rect);
check(near(big.scale, 0.5), `200 mm in a 100 mm hoop scales to 50 % (${big.scale})`);
check(near(big.width, 100) && near(big.height, 50), "the scaled size follows the factor");

// the other way round: height is what limits
const tall = fitScale({ w: 100, h: 300 }, rect);
check(near(tall.scale, 1 / 3), `300 mm down a 100 mm hoop scales to a third (${tall.scale})`);

// it never grows a design that already fits
const small = fitScale({ w: 40, h: 30 }, rect);
check(small.scale === 1 && small.width === 40 && small.height === 30, "a design that fits stays at 100 %");

// a margin is kept free
const withMargin = fitScale({ w: 200, h: 100 }, rect, 5);
check(near(withMargin.scale, 0.45), `5 mm to spare each side gives 45 % (${withMargin.scale})`);

// a square design in a round field: the corners, not the sides, are the limit
const round = { width: 100, height: 100, shape: "oval" as const };
const inRound = fitScale({ w: 100, h: 100 }, round);
check(near(inRound.scale, Math.SQRT1_2, 0.002), `a square in a round hoop fits on its diagonal (${inRound.scale})`);
check(near(inRound.width, 100 * Math.SQRT1_2, 0.2), "the scaled width fits the circle");

// a rounded rectangle takes more than a circle but less than a square
const rounded = { width: 100, height: 100, radius: 20, shape: "rect" as const };
const inRounded = fitScale({ w: 100, h: 100 }, rounded);
check(inRounded.scale < 1 && inRounded.scale > Math.SQRT1_2, `a rounded field is between a square and a circle (${inRounded.scale})`);

// a long, thin design in a round hoop is limited by its width only
const line = fitScale({ w: 300, h: 10 }, round);
check(line.scale > 0.33 && line.scale < 0.34, `a thin line fits a round hoop on its length (${line.scale})`);

// an oval frame is a stadium (round ends): a 100 × 100 square sits in a
// 200 × 100 one, a longer design is limited by its ends
const oval = { width: 200, height: 100, shape: "oval" as const };
check(fitScale({ w: 100, h: 100 }, oval).scale === 1, "a square fits a 200 × 100 oval");
const inOval = fitScale({ w: 300, h: 100 }, oval);
check(near(inOval.scale, 0.6, 0.002), `300 × 100 in a 200 × 100 oval scales to 60 % (${inOval.scale})`);

// nothing to scale
check(fitScale({ w: 0, h: 0 }, rect).scale === 1, "an empty box has nothing to scale");

// the fit moves real objects: the widths a stitch adds round its paths shrink
// with them, so even appliqué and zigzag designs come out inside the frame
const block = (stitch: DesignObject["stitch"], extra: Partial<DesignObject> = {}): DesignObject =>
  ({
    id: "o1",
    name: "Patch",
    thread: "t0",
    visible: true,
    locked: false,
    trimAfter: false,
    stopAfter: false,
    paths: [{ closed: true, nodes: [{ p: [0, 0] }, { p: [100, 0] }, { p: [100, 100] }, { p: [0, 100] }] }],
    stitch,
    ...extra,
  }) as DesignObject;

const tiny = { width: 20, height: 20 };
const stitches: [string, DesignObject["stitch"]][] = [
  ["appliqué", { type: "applique", cover: "satin", coverWidth: 4, coverOffset: 0.5, pullComp: 0.2 } as DesignObject["stitch"]],
  ["zigzag", { type: "running", zigzag: { width: 5, spacing: 0.4, pullComp: 0.3, angle: 0 } } as DesignObject["stitch"]],
  ["satin", { type: "satin", width: 6, density: 0.4, angle: 0 } as unknown as DesignObject["stitch"]],
];
for (const [name, stitch] of stitches) {
  const fitted = fitObjects([block(stitch)], tiny, 0.5);
  const box = objectBounds(fitted.objects[0]);
  check(fitted.scale > 0 && fitted.scale < 1, `${name}: a 100 mm block in a 20 mm hoop is scaled down (${fitted.scale})`);
  check(!!box && box.w <= 19.02 && box.h <= 19.02, `${name}: the stitched extent fits with the margin (${box?.w.toFixed(2)} × ${box?.h.toFixed(2)})`);
  check(!!box && near(box.x + box.w / 2, 10, 0.01) && near(box.y + box.h / 2, 10, 0.01), `${name}: and is centred in the hoop`);
}

// a design that fits is centred, not scaled
const offCentre = block({ type: "fill" } as DesignObject["stitch"], {
  paths: [{ closed: true, nodes: [{ p: [30, 30] }, { p: [40, 30] }, { p: [40, 40] }, { p: [30, 40] }] }],
});
const centred = fitObjects([offCentre], { width: 30, height: 30 }, 0.5);
const cbox = objectBounds(centred.objects[0]);
check(centred.scale === 1 && centred.moved, "a design that fits is moved, not scaled");
check(!!cbox && near(cbox.x + cbox.w / 2, 15, 0.01) && near(cbox.y + cbox.h / 2, 15, 0.01), "and it lands in the middle");

// a locked object is a promise: it is neither measured nor moved
const locked = block({ type: "fill" } as DesignObject["stitch"], { locked: true });
const kept = fitObjects([locked], tiny, 0.5);
check(kept.objects[0] === locked && kept.scale === 1 && !kept.moved, "a locked object stays as it is");

// a hidden one is not sewn, so it does not shrink the design
const hidden = block({ type: "fill" } as DesignObject["stitch"], { visible: false });
const shown = block({ type: "fill" } as DesignObject["stitch"], { id: "o2" });
const mixed = fitObjects([hidden, shown], tiny, 0.5);
check(mixed.objects[0] === hidden, "a hidden object stays as it is");
check(mixed.scale < 1 && mixed.objects[1] !== shown, "the visible object is fitted");

console.log(failed ? `\n${failed} failed` : "fitHoop: all passed");
