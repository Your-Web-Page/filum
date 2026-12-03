// Issues from the stitch settings (dense satins and fills, zig-zag underlay
// without a contour, guided rows bunching where the guide bends) and what a
// stretchy fabric shows (engine quality.rs: fills sewn towards each other,
// outlines sewn apart from their shape), each with its one-click fix.

import type { DesignObject, PlanData, StitchDocument, StitchParams, StitchQuality, SubPath } from "../types";
import { defaultFill, defaultSatin } from "./geometry";
import type { Issue } from "./issues";
import { settingIssues, stretchIssues, zigzagIssues } from "./stitchIssues";

function ok(c: unknown, msg: string) {
  if (!c) throw new Error(msg);
  console.log("ok  ", msg);
}

type Satin = Extract<StitchParams, { type: "satin" }>;
type Fill = Extract<StitchParams, { type: "fill" }>;
const rect = (x: number, y: number, w: number, h: number): SubPath[] => [
  { closed: true, nodes: [{ p: [x, y] }, { p: [x + w, y] }, { p: [x + w, y + h] }, { p: [x, y + h] }] },
];
const obj = (id: string, paths: SubPath[], stitch: StitchParams): DesignObject =>
  ({ id, name: id, thread: "t0", visible: true, locked: false, paths, stitch, trimAfter: false, stopAfter: false }) as DesignObject;
const satin = (id: string, y: number, more: Partial<Satin> = {}) =>
  obj(id, [{ closed: false, nodes: [{ p: [10, y] }, { p: [60, y] }] }], { ...defaultSatin(), type: "satin", width: 3, underlayAuto: false, ...more });
const fill = (id: string, paths: SubPath[], more: Partial<Fill> = {}) => obj(id, paths, { ...defaultFill(), type: "fill", method: "tatami", ...more });
const doc = (objects: DesignObject[], fabric = "cotton") => ({ objects, fabric, threads: [], options: {} }) as unknown as StitchDocument;
const quality = (q: Partial<StitchQuality>) =>
  ({
    drops: 0,
    short: 0,
    rehits: 0,
    travelRehits: 0,
    holeLimit: 17,
    objects: [],
    hotSpots: [],
    narrowFills: [],
    facingFills: [],
    outlinesApart: [],
    ...q,
  }) as NonNullable<PlanData["quality"]>;
const settings = (o: DesignObject) => settingIssues(o, [0, 0]).map((i) => ({ ...i, id: o.id, objId: o.id }));
const fixed = (d: StitchDocument, i: Issue) => {
  const f = i.fix!;
  if (f.doc) return f.doc(d);
  return { ...d, objects: d.objects.map((o) => (o.id === i.objId || f.scope?.(o) ? (f.apply!(o) ?? o) : o)) };
};

// a satin closer than the Dense preset (0.3 mm) warns, the fix sets the standard 0.4 mm; satins over foam are dense on purpose
{
  const a = satin("a", 10, { spacing: 0.25 });
  const dense = settings(a);
  ok(dense.length === 1 && dense[0].title === "Very dense satin" && dense[0].level === "warning", "a 0.25 mm satin is too dense");
  ok(dense[0].fix?.label === "Set 0.4 mm", "fix: the standard 0.4 mm");
  const after = fixed(doc([a]), dense[0]).objects[0].stitch;
  ok(after.type === "satin" && after.spacing === 0.4, "the fix sets it");
  ok(!settings(satin("b", 10, { spacing: 0.3 })).length, "0.3 mm (the Dense preset) is fine");
  ok(!settings(satin("c", 10, { spacing: 0.2, foam: {} as Satin["foam"] })).length, "not over foam");
  ok(!settings(satin("d", 10, { spacing: 0.25, method: "eStitch" })).length, "only satin stitches: an E-stitch's spacing is something else");
  const f = fill("f", rect(0, 0, 20, 20), { rowSpacing: 0.15 });
  ok(settings(f)[0]?.title === "Very dense fill" && settings(f)[0]?.fix?.label === "Set 0.25 mm", "dense fills keep their check and fix");
}

// zig-zag underlay without a contour: one issue for all of them at the widest; automatic underlay and 3D choose their own
{
  const d = doc([
    satin("a", 10, { zigzagUnderlay: true, contourUnderlay: false }),
    satin("b", 20, { zigzagUnderlay: true, contourUnderlay: false, width: 5 }),
    satin("c", 30, { zigzagUnderlay: true, contourUnderlay: true }),
    satin("d", 40, { zigzagUnderlay: true, contourUnderlay: false, underlayAuto: true }),
    satin("e", 50, { zigzagUnderlay: true, contourUnderlay: false, foam: {} as Satin["foam"] }),
  ]);
  const zz = zigzagIssues(d);
  ok(zz.length === 1 && zz[0].objId === "b" && zz[0].title === "Zig-zag underlay only", `one issue, at the widest (${zz.map((i) => i.objId)})`);
  ok(zz[0].fix?.label === "Add contour underlay (2)" && zz[0].detail.startsWith("2 satins sew"), zz[0].detail);
  const after = fixed(d, zz[0]).objects.map((o) => o.stitch.type === "satin" && o.stitch.contourUnderlay);
  ok(after.join() === "true,true,true,false,false", `the fix adds a contour to both (${after})`);
  const one = zigzagIssues(doc([d.objects[0]]));
  ok(one[0]?.title === "Zig-zag underlay only" && one[0].fix?.label === "Add contour underlay", "one satin: singular");
}

// guided rows: where the guide turns at 60° to its ends' line, copied rows come to half their spacing; parallel rows don't bunch
{
  const guide: SubPath = { closed: false, nodes: [{ p: [0, 10] }, { p: [10, 10] }, { p: [15, 18.66] }, { p: [20, 10] }, { p: [30, 10] }] };
  const g = fill("g", rect(0, 0, 30, 30), { method: "guided", guide, rowSpacing: 0.4 });
  const b = settings(g);
  ok(b.length === 1 && b[0].title === "Rows bunch where the guide bends" && b[0].level === "info", b.map((i) => i.title).join());
  ok(b[0].detail.includes("as close as 0.2 mm instead of 0.4 mm"), b[0].detail);
  ok(Math.abs(b[0].at[0] - 12.5) < 3, `located on the steep part (${b[0].at})`);
  const after = fixed(doc([g]), b[0]).objects[0].stitch;
  ok(after.type === "fill" && after.guidedStrategy === "parallel", "the fix: parallel rows");
  ok(settings(fill("t", rect(0, 0, 30, 30), { method: "guided", guide, rowSpacing: 0.25 }))[0]?.level === "warning", "rows under 0.2 mm: a warning");
  ok(!settings(fill("p", rect(0, 0, 30, 30), { method: "guided", guide, guidedStrategy: "parallel" })).length, "parallel rows don't bunch");
  const gentle: SubPath = { closed: false, nodes: [{ p: [0, 10] }, { p: [15, 12] }, { p: [30, 10] }] };
  ok(!settings(fill("s", rect(0, 0, 30, 30), { method: "guided", guide: gentle })).length, "a gentle guide is fine");
  // the steep part outside the shape doesn't count
  ok(!settings(fill("o", rect(22, 0, 8, 30), { method: "guided", guide })).length, "a bend beside the shape is fine");
}

// stretchy fabric: fills sewn towards each other get a start at the shared edge; an outline apart from its shape moves next to it
{
  const left = fill("left", rect(0, 0, 10, 10));
  const right = fill("right", rect(10, 0, 10, 10));
  const d = doc([left, right], "knit");
  const facing = stretchIssues(d, quality({ facingFills: [{ first: 0, second: 1, at: [10, 5] }] }));
  ok(facing.length === 1 && facing[0].objId === "right" && facing[0].fix?.label === "Start at the shared edge", "fills sewn towards each other");
  // a one-way tatami over an underlay goes on from where the underlay ends: a start point can't turn it, so no fix
  const over = stretchIssues(d, quality({ facingFills: [{ first: 0, second: 1, at: [10, 5] }] }), () => true);
  ok(!over[0].fix && over[0].detail.endsWith("Sewing right from that edge outwards pushes both the same way."), over[0].detail);
  const r = fixed(d, facing[0]).objects[1];
  ok(r.start?.join() === "10,5" && r.end?.[0] === 20, `starts on the shared edge, ends on the far side (${r.start} → ${r.end})`);

  const outline = obj("outline", rect(0, 0, 10, 10), { type: "running", length: 2.5, tolerance: 0.2, repeats: 1, beanRepeats: 0 } as StitchParams);
  const d2 = doc([left, fill("other", rect(40, 0, 10, 10)), fill("third", rect(60, 0, 10, 10)), outline], "knit");
  const apart = stretchIssues(d2, quality({ outlinesApart: [{ shape: 0, line: 3, between: 2 }] }));
  ok(apart.length === 1 && apart[0].detail.startsWith("2 other objects are sewn between left and its outline outline"), apart[0]?.detail ?? "none");
  const order = fixed(d2, apart[0]).objects.map((o) => o.id);
  ok(order.join() === "left,outline,other,third", `the fix sews it right after its shape (${order})`);
  ok(stretchIssues(d2, quality({ outlinesApart: [{ shape: 0, line: 3, between: 1 }] }))[0].detail.startsWith("Another object is"), "one between: singular");
}
