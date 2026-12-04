// Dividing a design for hoops (npm run test:match hoopSplit): the fills cut at
// the seams, one group per section, the shapes left whole and the crosses.

import type { DesignObject, StitchDocument } from "../types";
import { gridFor, sectionName, splitForHoops } from "./hoopSplit";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};

const rect = (x: number, y: number, w: number, h: number): DesignObject["paths"] => [
  { closed: true, nodes: [{ p: [x, y] }, { p: [x + w, y] }, { p: [x + w, y + h] }, { p: [x, y + h] }] },
];

const obj = (id: string, paths: DesignObject["paths"], stitch: DesignObject["stitch"], extra: Partial<DesignObject> = {}): DesignObject =>
  ({ id, name: id, thread: "t0", visible: true, locked: false, paths, stitch, trimAfter: false, stopAfter: false, ...extra }) as DesignObject;

const fillStitch = { type: "fill", method: "tatami", angle: 0, rowSpacing: 0.4 } as DesignObject["stitch"];

const docOf = (objects: DesignObject[]): StitchDocument =>
  ({
    version: 1,
    name: "test",
    threads: [{ id: "t0", name: "Black", color: "#000000", brand: "", code: "" }],
    objects,
    hoop: { name: "200 × 200 mm", width: 200, height: 200 },
  }) as unknown as StitchDocument;

// how many sections a design needs
check(gridFor({ x: 0, y: 0, w: 300, h: 200 }, { width: 150, height: 150 }).cols === 2, "300 mm across a 150 mm hoop: two columns");
check(gridFor({ x: 0, y: 0, w: 300, h: 200 }, { width: 150, height: 150 }).rows === 2, "200 mm down a 150 mm hoop: two rows");
check(gridFor({ x: 0, y: 0, w: 120, h: 120 }, { width: 400, height: 400 }).cols === 1, "a design that fits needs one column");
check(sectionName(1, 1, 2, 2) === "Hoop 4 · bottom right", `the fourth section is the bottom right (${sectionName(1, 1, 2, 2)})`);
check(sectionName(0, 0, 3, 3) === "Hoop 1 · top left", "the first section is the top left");
check(sectionName(1, 1, 3, 3) === "Hoop 5 · middle centre", "the middle of a 3 × 3 grid is the centre");

// a big fill cut into four, a satin and a line moved whole
const big = obj("big", rect(0, 0, 100, 100), fillStitch);
const satin = obj("satin", [{ closed: false, nodes: [{ p: [10, 12] }, { p: [40, 12] }] }], {
  type: "satin",
  width: 3,
  method: "satin",
} as DesignObject["stitch"]);
const line = obj("line", [{ closed: false, nodes: [{ p: [0, 95] }, { p: [100, 95] }] }], {
  type: "running",
  length: 2.5,
  tolerance: 0.2,
  repeats: 1,
  beanRepeats: 0,
} as DesignObject["stitch"]);
const doc = docOf([big, satin, line]);

const r = splitForHoops(doc, { cols: 2, rows: 2, marks: true, markSize: 5 })!;
check(!!r, "a design is divided");
check(r.sections.length === 4, `four sections (${r.sections.length})`);
check(r.cut === 1, `the one fill is cut (${r.cut})`);
check(r.whole === 1, `only the line still crosses a seam (${r.whole})`);
check(r.marks === 4, `a cross in each of the four hoops (${r.marks})`);

const pieces = r.doc.objects.filter((x) => x.name === "big");
check(pieces.length === 4, `the big fill becomes four pieces (${pieces.length})`);
check(
  pieces.every((x) => x.paths.length === 1 && x.paths[0].nodes.length === 4),
  "each piece is a whole rectangle",
);
// each piece is in the hoop its middle lies in
const bucketsOf = (x: DesignObject) => {
  const b = x.paths.flatMap((p) => p.nodes.map((n) => n.p));
  const cx = b.reduce((s, q) => s + q[0], 0) / b.length;
  const cy = b.reduce((s, q) => s + q[1], 0) / b.length;
  return (cx < 50 ? "left" : "right") + "-" + (cy < 50 ? "top" : "bottom");
};
check(new Set(pieces.map(bucketsOf)).size === 4, "the four pieces sit one in each section");

// the group of a section is named after its hoop, and the pieces are in it
const topLeft = r.sections[0];
const g = r.doc.objects.find((x) => topLeft.ids.includes(x.id))?.group;
check(!!g && r.doc.groupNames?.[g] === "Hoop 1 · top left", `the first section's group is named for its hoop (${g && r.doc.groupNames?.[g]})`);
const nameOf = (id: string) => r.doc.objects.find((x) => x.id === id)?.name;
check(topLeft.ids.includes(satin.id) && topLeft.ids.some((id) => nameOf(id) === "big"), "the satin and a piece of the fill are in the first hoop");
check(!topLeft.ids.includes(line.id), "the line is in the hoop its middle falls in");
check(
  r.doc.objects.filter((x) => x.name === "Registration cross").every((x) => x.paths.length === 2),
  "a cross is two straight lines",
);
// the crosses are sewn first in their hoop
const firsts = r.doc.objects.filter((x) => x.group && x.name === "Registration cross").length;
check(firsts === 4, `each of the four crosses is in a hoop group (${firsts})`);
check(
  r.sections.every((sec) => r.doc.objects.find((x) => x.id === sec.ids[0])?.name === "Registration cross"),
  "the crosses go first in each hoop",
);

// no crosses when they are turned off
const plain = splitForHoops(doc, { cols: 2, rows: 2, marks: false, markSize: 5 })!;
check(plain.marks === 0 && plain.doc.objects.length === 4 + 2, `no crosses: four pieces, the satin and the line (${plain.doc.objects.length})`);
check(plain.doc.objects.filter((x) => x.name === "Registration cross").length === 0, "nothing stitched for registration");

// a locked fill keeps its shape
const locked = splitForHoops(docOf([obj("locked", rect(0, 0, 100, 100), fillStitch, { locked: true })]), { cols: 2, rows: 2, marks: false, markSize: 5 })!;
check(locked.cut === 0, "a locked fill is not cut");
check(locked.whole === 1, "a locked fill crossing a seam is reported");
// a hoop with one object carries the hoop in the object's name
check(locked.doc.objects[0].name === "locked · hoop 4", `a lone object is named for its hoop (${locked.doc.objects[0].name})`);

// one section asked for: nothing to do
check(splitForHoops(doc, { cols: 1, rows: 1, marks: true, markSize: 5 }) === null, "one section is not a division");
check(splitForHoops(docOf([]), { cols: 2, rows: 2, marks: true, markSize: 5 }) === null, "an empty design is not a division");

console.log(failed ? `${failed} FAILED` : "all passed");
if (failed) throw new Error(`${failed} hoop split checks failed`);
