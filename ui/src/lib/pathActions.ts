// The menu actions of lib/pathOps.ts: on the selection, as one undo step.

import { useStore } from "../store";
import { combineShapes } from "./arrange";
import { joinObjects, joinsAtEnds, makeCompound, releaseCompound } from "./pathOps";

const store = () => useStore.getState();

export function joinSelection() {
  const s = store();
  // Closed shapes have no ends to join: they meet where they cross, and the
  // join keeps the outline around them both, so the shared middle is sewn
  // once instead of twice.
  const closed = s.doc.objects.filter((o) => s.selection.includes(o.id) && !o.locked);
  if (closed.length > 1 && !joinsAtEnds(closed)) return void combineShapes("unite", "join");
  const r = joinObjects(s.doc, s.selection);
  if (r.error) return s.toast(r.error);
  s.commit(() => r.doc);
  s.select(s.selection.filter((id) => r.doc.objects.some((o) => o.id === id)));
}

export function compoundSelection() {
  const s = store();
  const r = makeCompound(s.doc, s.selection);
  if (r.error) return s.toast(r.error);
  s.commit(() => r.doc);
  s.select(s.selection.filter((id) => r.doc.objects.some((o) => o.id === id)));
}

export function releaseSelection() {
  const s = store();
  const r = releaseCompound(s.doc, s.selection);
  if (r.error) return s.toast(r.error);
  s.commit(() => r.doc);
  s.select(r.ids);
}
