// What a stitch plan does for each object: the stitches it sews and the
// connection to the object after it. Shared by the Layers list, the context
// bar, the Issues checks and the hidden-stitching report.

import { FLAG, NO_OBJECT, type Connection, type PlanData, type StitchDocument } from "../types";

const counts = new WeakMap<object, Uint32Array>();

/** Stitches each object sews, by its index in the planned document (jumps, trims and the other commands are not stitches). */
export function stitchesPerObject(plan: Pick<PlanData, "flags" | "objects">): Uint32Array {
  const hit = counts.get(plan);
  if (hit) return hit;
  const { flags, objects } = plan;
  let size = 0;
  for (let i = 0; i < objects.length; i++) if (objects[i] !== NO_OBJECT && objects[i] >= size) size = objects[i] + 1;
  const out = new Uint32Array(size);
  for (let i = 0; i < flags.length; i++) if (objects[i] !== NO_OBJECT && !(flags[i] & FLAG.COMMANDS)) out[objects[i]]++;
  counts.set(plan, out);
  return out;
}

export interface ObjectSewing {
  stitches: number;
  /** Left out completely: objects sewn on top hide it (Design ▸ Hidden stitching). */
  covered: boolean;
  /** How the needle goes on to the next object (none after the last one sewn). */
  after?: Connection;
}

/** What the plan of `doc` sews for each of its objects, by object id. */
export function sewingById(doc: Pick<StitchDocument, "objects">, plan: PlanData): Map<string, ObjectSewing> {
  const n = stitchesPerObject(plan);
  const after = new Map((plan.links ?? []).map((c) => [c.from, c]));
  const covered = new Set(plan.covered);
  return new Map(doc.objects.map((o, i) => [o.id, { stitches: n[i] ?? 0, covered: covered.has(i), after: after.get(i) }]));
}
