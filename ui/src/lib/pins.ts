// Start and end pins (an object's `start` and `end`): where they may sit on
// an object, and how they stay on it when it is edited or remade. Pins that
// snap onto the object and go with the pieces of a split after
// effepol/NOVAstitch-designer.

import type { DesignObject, StitchDocument, Vec2 } from "../types";
import { PIN_AT_END } from "../generated/engine";
import { nearestOnPaths } from "./bezier";
import type { Box } from "./geometry";
import { flatten, satinOutlineRings } from "./geometry";
import { insideRings, ringsToPaths } from "./regions";
import { dist } from "./vec";

export type PinKind = "start" | "end";

/** How far from a piece a pin may lie and still go with it when its object is split or remade (mm). */
export const KEEP_REACH = 2;

/**
 * Where an object's pins sit: on its line (sewn from there, partway along
 * too), at one of its line's two ends (a motif faces the way it is sewn),
 * inside its shape or on its edge, or anywhere (ripples).
 */
export function pinPlace(o: DesignObject): "line" | "ends" | "area" | "free" {
  const st = o.stitch;
  if (st.type === "running") return st.ripple ? "free" : st.motif ? "ends" : "line";
  return st.type === "satin" || st.type === "fill" || st.type === "applique" ? "area" : "free";
}

/** The sub-paths a line's pin goes on: the start begins the first, the end ends the last (as the engine sews them). */
const pinPaths = (o: DesignObject, kind?: PinKind) => (kind === "start" ? o.paths.slice(0, 1) : kind === "end" ? o.paths.slice(-1) : o.paths);

/** The outline of an object's shape: a satin's column, a fill's closed paths. */
function areaRings(o: DesignObject): Vec2[][] {
  return satinOutlineRings(o) ?? o.paths.filter((sp) => sp.closed && sp.nodes.length >= 3).map((sp) => flatten(sp, 12));
}

/** Where a pin dropped at `p` lands on its object: on its line (an end when that near it), inside its shape or on its edge. */
export function snapPin(o: DesignObject, p: Vec2, kind?: PinKind): Vec2 {
  const place = pinPlace(o);
  if (place === "line" || place === "ends") {
    const paths = pinPaths(o, kind);
    const h = nearestOnPaths(paths, p);
    if (!h) return p;
    const sp = paths[h.sp];
    if (sp.closed) return h.p;
    const ends = [sp.nodes[0].p, sp.nodes[sp.nodes.length - 1].p];
    const end = dist(h.p, ends[0]) <= dist(h.p, ends[1]) ? ends[0] : ends[1];
    // that near an end it is sewn from the end anyway
    return place === "ends" || dist(h.p, end) <= PIN_AT_END ? end : h.p;
  }
  if (place === "area") {
    const rings = areaRings(o);
    if (!rings.length || insideRings(rings, p)) return p;
    return nearestOnPaths(ringsToPaths(rings), p)?.p ?? p;
  }
  return p;
}

/** How far a point is from an object: 0 inside its shape, else from its nearest line or edge (mm). */
export function distanceTo(o: DesignObject, p: Vec2): number {
  if (pinPlace(o) === "area") {
    const rings = areaRings(o);
    if (rings.length) return insideRings(rings, p) ? 0 : (nearestOnPaths(ringsToPaths(rings), p)?.d ?? Infinity);
  }
  return nearestOnPaths(o.paths, p)?.d ?? Infinity;
}

/**
 * The pieces an object `from` was split or remade into, with its start and
 * end pins: each goes to the piece it lies on (or the nearest within `reach`
 * mm), snapped onto it; further from every piece, it is let go (automatic).
 * The other pieces get none.
 */
export function keepPins(from: Pick<DesignObject, "start" | "end">, pieces: DesignObject[], reach = KEEP_REACH): DesignObject[] {
  const owner = (p: Vec2 | undefined) => {
    let best = -1;
    let bestD = Infinity;
    if (p)
      pieces.forEach((o, i) => {
        const d = distanceTo(o, p);
        if (d <= reach && d < bestD) [best, bestD] = [i, d];
      });
    return best;
  };
  const [s, e] = [owner(from.start), owner(from.end)];
  return pieces.map((o, i) => ({
    ...o,
    start: i === s ? snapPin(o, from.start!, "start") : undefined,
    end: i === e ? snapPin(o, from.end!, "end") : undefined,
  }));
}

/** One object remade from another, with its pins (see keepPins). */
export const keepPinsOn = (from: Pick<DesignObject, "start" | "end">, piece: DesignObject): DesignObject => keepPins(from, [piece])[0];

/**
 * After an edit: a pin that sat on an object's line stays on it when the
 * line changes (node edits, path operations), at its nearest point. Pins
 * moved with their object (transforms) or placed by hand stay as they are.
 */
export function followPins(next: StitchDocument, prev: StitchDocument): StitchDocument {
  if (next.objects === prev.objects) return next;
  let before: Map<string, DesignObject> | null = null;
  let objects: DesignObject[] | null = null;
  next.objects.forEach((o, i) => {
    if ((!o.start && !o.end) || prev.objects[i] === o || pinPlace(o) !== "line") return;
    before ??= new Map(prev.objects.map((x) => [x.id, x]));
    const was = before.get(o.id);
    if (!was || was.paths === o.paths || pinPlace(was) !== "line") return;
    const follow = (kind: PinKind): Vec2 | undefined => {
      const p = o[kind];
      if (!p || dist(snapPin(was, p, kind), p) > 0.02) return p;
      const q = snapPin(o, p, kind);
      return dist(q, p) > 1e-9 ? q : p;
    };
    const [start, end] = [follow("start"), follow("end")];
    if (start !== o.start || end !== o.end) (objects ??= next.objects.slice())[i] = { ...o, start, end };
  });
  return objects ? { ...next, objects } : next;
}

// ---------------------------------------------------------------------------
// Anchors: the nine places a selection's start or end can be put

/** Where on a box a pin goes: the centre, the middle of a side, or a corner. */
export type PinAnchor = "center" | "left" | "right" | "top" | "bottom" | "top-left" | "top-right" | "bottom-right" | "bottom-left";

/** The nine anchors in the order the picker shows them (top-left first, row by row). */
export const PIN_ANCHORS: { id: PinAnchor; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top", label: "Top centre" },
  { id: "top-right", label: "Top right" },
  { id: "left", label: "Left centre" },
  { id: "center", label: "Centre" },
  { id: "right", label: "Right centre" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom", label: "Bottom centre" },
  { id: "bottom-right", label: "Bottom right" },
];

/** The anchor's point in `b` (mm). */
export function anchorIn(b: Box, anchor: PinAnchor): Vec2 {
  const x = anchor.includes("left") ? b.x : anchor.includes("right") ? b.x + b.w : b.x + b.w / 2;
  const y = anchor.includes("top") ? b.y : anchor.includes("bottom") ? b.y + b.h : b.y + b.h / 2;
  return [x, y];
}

/**
 * The pin a selection's start (or end) gets at `anchor` of the selection's box:
 * snapped onto the object that sews first (or last), because a pin has to lie on
 * what it stitches.
 */
export function pinFor(o: DesignObject, box: Box, anchor: PinAnchor, kind: PinKind): Vec2 {
  return snapPin(o, anchorIn(box, anchor), kind);
}

/**
 * Which anchor a pin came from: null when it is automatic or placed by hand
 * somewhere else, and also when more than one anchor reaches it (from outside a
 * shape, its centre and a corner can be the same nearest point) — the pin's own
 * coordinates say where it is then, rather than one cell claiming it.
 */
export function anchorOf(o: DesignObject, box: Box, kind: PinKind, tol = 0.05): PinAnchor | null {
  const p = o[kind];
  if (!p) return null;
  const hits = PIN_ANCHORS.filter((a) => dist(pinFor(o, box, a.id, kind), p) <= tol);
  return hits.length === 1 ? hits[0].id : null;
}

/**
 * The pins of layer `i` of `count` when a set of colour layers (a gradient,
 * a tartan) is made or remade from `layers` (one object: the shape it is
 * made from). The set begins at the first layer's start and ends at its last
 * layer's end, so the set's end moves to whichever layer is last now; a
 * layer kept keeps its own pins, a new one has none.
 */
export function layerPins(layers: Pick<DesignObject, "start" | "end">[], i: number, count: number): Pick<DesignObject, "start" | "end"> {
  const last = layers.length - 1;
  const own = i < last ? layers[i]?.end : undefined;
  return { start: layers[i]?.start, end: i === count - 1 ? (layers[last]?.end ?? own) : own };
}

/** The pins of the one object a set of colour layers goes back to: the first layer's start, the set's end. */
export const setPins = (layers: Pick<DesignObject, "start" | "end">[]): Pick<DesignObject, "start" | "end"> => ({
  start: layers[0]?.start,
  end: layers[layers.length - 1]?.end ?? layers[0]?.end,
});
