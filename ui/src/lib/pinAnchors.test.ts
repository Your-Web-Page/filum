// Start and end on the selection's box (npm run test:match pinAnchors): the
// nine anchors, and the pins they give a group's first and last object.

import type { DesignObject, Vec2 } from "../types";
import { anchorIn, anchorOf, PIN_ANCHORS, pinFor, snapPin } from "./pins";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};
const same = (a: Vec2 | null, b: Vec2, tol = 0.01) => !!a && Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;

const box = { x: 20, y: 20, w: 40, h: 40 };
/** The whole selection: wider than the object inside it, as a group is. */
const group = { x: 0, y: 0, w: 200, h: 100 };

const quad = (x: number, y: number, w: number, h: number): DesignObject["paths"] => [
  {
    closed: true,
    nodes: [{ p: [x, y] }, { p: [x + w, y] }, { p: [x + w, y + h] }, { p: [x, y + h] }],
  },
];

const obj = (id: string, paths: DesignObject["paths"], stitch: DesignObject["stitch"]): DesignObject =>
  ({ id, name: id, thread: "t0", visible: true, locked: false, paths, stitch }) as DesignObject;

const fill = obj("fill", quad(20, 20, 40, 40), { type: "fill", method: "tatami", angle: 0, rowSpacing: 0.4 } as DesignObject["stitch"]);
const line = obj(
  "line",
  [
    {
      closed: false,
      nodes: [{ p: [0, 50] }, { p: [100, 50] }],
    },
  ],
  { type: "running", length: 2.5, tolerance: 0.2, repeats: 1, beanRepeats: 0 } as DesignObject["stitch"],
);

// the nine places, on a box
const at = (anchor: (typeof PIN_ANCHORS)[number]["id"]) => anchorIn(box, anchor);
check(anchorIn(box, "center")[0] === 40 && anchorIn(box, "center")[1] === 40, "centre is the middle");
check(same(at("top-left"), [20, 20]), "top left is the corner");
check(same(at("top"), [40, 20]), "top centre is the middle of the top");
check(same(at("top-right"), [60, 20]), "top right is the corner");
check(same(at("left"), [20, 40]), "left centre is the middle of the left side");
check(same(at("right"), [60, 40]), "right centre is the middle of the right side");
check(same(at("bottom-left"), [20, 60]), "bottom left is the corner");
check(same(at("bottom"), [40, 60]), "bottom centre is the middle of the bottom");
check(same(at("bottom-right"), [60, 60]), "bottom right is the corner");
check(PIN_ANCHORS.length === 9, `nine places (${PIN_ANCHORS.length})`);
check(new Set(PIN_ANCHORS.map((a) => a.id)).size === 9, "each place once");
check(
  PIN_ANCHORS.every((a) => !!a.label),
  "each place has a name",
);

// a single object: its own box, and the pin lands on it
check(same(pinFor(fill, box, "center", "start"), [40, 40]), "a fill starts at its centre");
check(same(pinFor(fill, box, "bottom-right", "start"), [60, 60]), "a fill starts at its bottom right corner");
check(same(pinFor(line, { x: 0, y: 50, w: 100, h: 0 }, "center", "start"), [50, 50]), "a line starts mid-way");
check(same(pinFor(line, { x: 0, y: 50, w: 100, h: 0 }, "top-left", "start"), [0, 50]), "a line starts at its first point");

// a whole selection: the anchor is the selection's, the pin stays on its object
check(same(pinFor(fill, group, "top-left", "start"), [20, 20]), "the group's top left reaches the fill at its own nearest corner");
check(same(pinFor(fill, group, "bottom-right", "end"), [60, 60]), "the group's bottom right becomes the fill's end");
check(same(pinFor(fill, group, "center", "start"), [60, 50]), "the group's centre (outside the fill) reaches its nearest edge");
check(same(pinFor(line, group, "right", "end"), [100, 50]), "the group's right reaches the line's far end");
// a pin a person dragged: not one of the nine
check(snapPin(fill, [33, 33], "start")[0] === 33, "a point inside a fill is kept");

// which anchor a pin is at, so the picker shows the one in force
const pinned = (kind: "start" | "end", anchor: (typeof PIN_ANCHORS)[number]["id"]) => ({ ...fill, [kind]: pinFor(fill, group, anchor, kind) });
check(anchorOf(pinned("start", "top-left"), group, "start") === "top-left", "a pin at the group's top left reads as that");
check(
  anchorOf({ ...fill, end: pinFor(fill, box, "bottom-right", "end") }, box, "end") === "bottom-right",
  "a pin at an object's own bottom right reads as that",
);
// two anchors can land on one pin (from outside a shape, its centre and its right edge
// can be the same nearest point): then no cell claims it, and the pin's own coordinates say where it is
const edge = pinFor(fill, group, "right", "end");
check(same(pinFor(fill, group, "center", "end"), edge), "the centre and the right reach one point here");
check(anchorOf({ ...fill, end: edge }, group, "end") === null, "a pin two anchors share lights no cell");
check(anchorOf({ ...fill, start: [33, 33] }, group, "start") === null, "a pin placed by hand reads as none of them");
check(anchorOf(fill, group, "start") === null, "an automatic pin reads as none of them");
check(anchorOf({ ...fill, start: pinFor(fill, group, "top-left", "start") }, group, "end") === null, "a start pin is not an end pin");

console.log(failed ? `${failed} FAILED` : "all passed");
if (failed) throw new Error(`${failed} pin anchor checks failed`);
