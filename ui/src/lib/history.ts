// The undo history as steps: what changed between one version of the design
// and the next, for the History list. Edits leave untouched objects alone, so
// a changed object is a new object; the comparison is by identity, not values.
// Pure functions on documents.

import type { DesignObject, StitchDocument } from "../types";

export interface Change {
  /** Objects the step added. */
  added: number;
  /** Objects it removed. */
  removed: number;
  /** Objects it changed. */
  changed: number;
  /** The thread chart differs. */
  threads: boolean;
  /** The hoop differs. */
  hoop: boolean;
  /** The design's name differs. */
  name: boolean;
}

const byId = (objects: readonly DesignObject[]) => new Map(objects.map((o) => [o.id, o]));

/** What one version of the design did to the one before it. */
export function changesBetween(before: StitchDocument, after: StitchDocument): Change {
  const a = byId(before.objects);
  const b = byId(after.objects);
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [id, o] of b) {
    const was = a.get(id);
    if (!was) added++;
    else if (was !== o) changed++;
  }
  for (const id of a.keys()) if (!b.has(id)) removed++;
  return { added, removed, changed, threads: before.threads !== after.threads, hoop: before.hoop !== after.hoop, name: before.name !== after.name };
}

/** True when a step left the design as it was. */
export const noChange = (c: Change) => !c.added && !c.removed && !c.changed && !c.threads && !c.hoop && !c.name;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line for the History list: "3 objects changed · 1 object added". */
export function describeChange(c: Change): string {
  const parts: string[] = [];
  if (c.changed) parts.push(count(c.changed, "object changed", "objects changed"));
  if (c.added) parts.push(count(c.added, "object added", "objects added"));
  if (c.removed) parts.push(count(c.removed, "object removed", "objects removed"));
  if (c.threads) parts.push("threads changed");
  if (c.hoop) parts.push("hoop changed");
  if (c.name) parts.push("renamed");
  return parts.length ? parts.join(" · ") : "No change";
}
