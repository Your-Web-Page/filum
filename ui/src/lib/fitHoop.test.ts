// Fitting a design in the hoop (npm run test:match fitHoop): the factor, the
// rounded and oval fields, and never growing a design.

import { fitScale, hoopUse } from "./fitHoop";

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

// how much of the hoop a design uses
check(hoopUse({ w: 50, h: 50 }, rect) === 1, "a design that fits uses the hoop fully (nothing to do)");
check(near(hoopUse({ w: 200, h: 100 }, rect), 0.5), "a design twice the hoop is at half use");

console.log(failed ? `\n${failed} failed` : "fitHoop: all passed");
