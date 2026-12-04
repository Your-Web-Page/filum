// What each step of the undo history did (npm run test:match history): changed,
// added and removed objects, and the design's own settings.

import type { DesignObject, StitchDocument } from "../types";
import { changesBetween, describeChange, noChange } from "./history";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};

const obj = (id: string): DesignObject =>
  ({
    id,
    name: id,
    thread: "t0",
    visible: true,
    locked: false,
    paths: [],
    stitch: { type: "fill" },
    trimAfter: false,
    stopAfter: false,
  }) as unknown as DesignObject;

const THREADS = [{ id: "t0" }] as StitchDocument["threads"];
const HOOP = { name: "100", width: 100, height: 100 } as StitchDocument["hoop"];

const doc = (objects: DesignObject[], extra: Partial<StitchDocument> = {}): StitchDocument =>
  ({ version: 1, name: "design", threads: THREADS, hoop: HOOP, objects, ...extra }) as StitchDocument;

const a = obj("a");
const b = obj("b");
const before = doc([a, b]);

// no edit at all
const same = changesBetween(before, before);
check(noChange(same), "the same document has no changes");
check(describeChange(same) === "No change", "the same document says so");

// one object changed: the untouched one keeps its identity
const changedB = { ...b, name: "b2" };
const c1 = changesBetween(before, doc([a, changedB]));
check(c1.changed === 1 && c1.added === 0 && c1.removed === 0, "one object changed");
check(describeChange(c1) === "1 object changed", `one object changed reads well (${describeChange(c1)})`);

// added and removed
const c2 = changesBetween(before, doc([a, obj("c")]));
check(c2.added === 1 && c2.removed === 1 && c2.changed === 0, "one added, one removed");
check(describeChange(c2) === "1 object added · 1 object removed", `both are counted (${describeChange(c2)})`);

// several, in words
const c3 = changesBetween(before, doc([a, changedB, obj("c"), obj("d")]));
check(describeChange(c3) === "1 object changed · 2 objects added", `several read in the plural (${describeChange(c3)})`);

// the design's own settings
check(changesBetween(before, doc([a, b], { threads: [{ id: "t0" }, { id: "t1" }] as StitchDocument["threads"] })).threads, "a thread change is seen");
check(changesBetween(before, doc([a, b], { hoop: { name: "200", width: 200, height: 200 } as StitchDocument["hoop"] })).hoop, "a hoop change is seen");
const named = changesBetween(before, doc([a, b], { name: "other" }));
check(named.name && describeChange(named) === "renamed", "a rename is seen and named");

// a combined step lists everything, in a stable order
const all = changesBetween(before, doc([changedB, obj("z")], { name: "x", threads: [{ id: "t9" }] as StitchDocument["threads"] }));
check(
  describeChange(all) === "1 object changed · 1 object added · 1 object removed · threads changed · renamed",
  `everything is listed (${describeChange(all)})`,
);

// removing everything
const gone = changesBetween(before, doc([]));
check(gone.removed === 2 && gone.changed === 0, "removing every object is counted");
check(describeChange(gone) === "2 objects removed", `removals read in the plural (${describeChange(gone)})`);

console.log(failed ? `\n${failed} failed` : "history: all passed");
