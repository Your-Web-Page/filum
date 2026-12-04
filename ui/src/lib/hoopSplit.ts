// Dividing a design that is bigger than the hoop (multi-hoop sewing): the
// design is cut along a grid of seams, every section becomes a group of its
// own in sewing order, and a registration cross is stitched at each seam
// corner in every hoop that meets there, so the next hoop can be lined up on
// the marks the last one sewed.
//
// Fills are cut at the seams (lib/cut). Satins, running lines, appliqué and
// locked objects keep their shape and go whole into the hoop their middle
// falls in — a satin cut in two would lose its rails, so those are reported
// and cut by hand with the cutter where they straddle a seam.

import type { DesignObject, StitchDocument, Vec2 } from "../types";
import { cutFills } from "./cut";
import { boxCentre, defaultRunning, objectBounds, unionBoxes, uid, type Box } from "./geometry";
import { layerSetOf } from "./fillLayers";
import { pruneGroups } from "./layerRows";

/** The most seams each way (a 12 × 12 grid). */
const MAX_GRID = 12;

export interface HoopSplitOptions {
  /** Sections across and down. */
  cols: number;
  rows: number;
  /** Stitch a small cross at each seam corner in every hoop that meets there. */
  marks: boolean;
  /** The cross's arm length, mm (the whole cross is twice this). */
  markSize: number;
}

export const DEFAULT_HOOP_SPLIT: HoopSplitOptions = { cols: 2, rows: 2, marks: true, markSize: 5 };

export interface HoopSection {
  /** "Hoop 2 · bottom left". */
  name: string;
  /** The section's objects in sewing order. */
  ids: string[];
}

export interface HoopSplitResult {
  doc: StitchDocument;
  sections: HoopSection[];
  /** Fills divided at a seam. */
  cut: number;
  /** Shapes still crossing a seam (satins, lines, appliqué, locked objects). */
  whole: number;
  /** Registration crosses stitched. */
  marks: number;
}

const clampInt = (v: number) => Math.max(1, Math.min(MAX_GRID, Math.round(Number.isFinite(v) ? v : 1)));

/** How many sections a design needs to fit a hoop. */
export function gridFor(b: Box, hoop: { width: number; height: number }): { cols: number; rows: number } {
  const fit = (size: number, across: number) => (across > 0 ? clampInt(Math.ceil(size / across - 1e-6)) : 1);
  return { cols: fit(b.w, hoop.width), rows: fit(b.h, hoop.height) };
}

/** "Hoop 3 · top right": where a section sits in the design. */
export function sectionName(col: number, row: number, cols: number, rows: number): string {
  const across = cols > 3 ? `column ${col + 1}` : cols === 1 ? "" : col === 0 ? "left" : col === cols - 1 ? "right" : "centre";
  const down = rows > 3 ? `row ${row + 1}` : rows === 1 ? "" : row === 0 ? "top" : row === rows - 1 ? "bottom" : "middle";
  const where = [down, across].filter(Boolean).join(" ");
  return where ? `Hoop ${row * cols + col + 1} · ${where}` : `Hoop ${row * cols + col + 1}`;
}

/** A small cross: two straight running lines, sewn first in its hoop. */
function registrationCross(p: Vec2, size: number, thread: string): DesignObject {
  return {
    id: uid(),
    name: "Registration cross",
    thread,
    visible: true,
    locked: false,
    paths: [
      { closed: false, nodes: [{ p: [p[0] - size, p[1]] }, { p: [p[0] + size, p[1]] }] },
      { closed: false, nodes: [{ p: [p[0], p[1] - size] }, { p: [p[0], p[1] + size] }] },
    ],
    stitch: { type: "running", ...defaultRunning() },
    trimAfter: false,
    stopAfter: false,
  };
}

/** Does the seam a→c (axis-aligned) cross the object's box? */
function crossesSeam(o: DesignObject, a: Vec2, c: Vec2): boolean {
  const b = objectBounds(o);
  if (!b) return false;
  return a[0] === c[0] ? b.x < a[0] - 1e-6 && b.x + b.w > a[0] + 1e-6 : b.y < a[1] - 1e-6 && b.y + b.h > a[1] + 1e-6;
}

/** The cut piece's name without the " a"/" b" halves piled up by each seam. */
const baseName = (name: string) => name.replace(/( [ab])+$/, "");

/**
 * Divide `doc` into `cols × rows` hoop sections. Null when there is nothing
 * visible to divide, or when a single section was asked for.
 */
export function splitForHoops(doc: StitchDocument, o: HoopSplitOptions): HoopSplitResult | null {
  const cols = clampInt(o.cols);
  const rows = clampInt(o.rows);
  if (cols === 1 && rows === 1) return null;
  const b = unionBoxes(doc.objects.filter((x) => x.visible).map(objectBounds));
  if (!b || b.w < 1e-6 || b.h < 1e-6) return null;

  const xs = Array.from({ length: cols - 1 }, (_, i) => b.x + (b.w * (i + 1)) / cols);
  const ys = Array.from({ length: rows - 1 }, (_, i) => b.y + (b.h * (i + 1)) / rows);
  const pad = 10 + Math.max(b.w, b.h); // past the design, so each seam meets every edge it crosses

  // fills are cut seam by seam, so each piece is cut by every line that crosses it
  let out = doc;
  const seams: [Vec2, Vec2][] = [
    ...xs.map(
      (x) =>
        [
          [x, b.y - pad],
          [x, b.y + b.h + pad],
        ] as [Vec2, Vec2],
    ),
    ...ys.map(
      (y) =>
        [
          [b.x - pad, y],
          [b.x + b.w + pad, y],
        ] as [Vec2, Vec2],
    ),
  ];
  for (const [a, c] of seams) {
    const targets = out.objects.filter((x) => x.visible && !x.locked && x.stitch.type === "fill" && crossesSeam(x, a, c));
    if (!targets.length) continue;
    out = cutFills(out, targets, a, c).doc;
  }

  // a fill that no longer exists whole was divided (a gradient counts once)
  const alive = new Set(out.objects.map((x) => x.id));
  const dividedSets = new Set<string>();
  for (const x of doc.objects) if (x.stitch.type === "fill" && !alive.has(x.id)) dividedSets.add(layerSetOf(x) ?? x.id);
  const cut = dividedSets.size;

  // what still crosses a seam: shapes that were not cut
  const whole = out.objects.filter(
    (x) => x.visible && (xs.some((s) => crossesSeam(x, [s, 0], [s, 0])) || ys.some((s) => crossesSeam(x, [0, s], [0, s]))),
  ).length;

  // which section an object belongs to: the one its middle falls in
  const cellW = b.w / cols;
  const cellH = b.h / rows;
  const homeOf = (x: DesignObject) => {
    const bb = objectBounds(x);
    const c = bb ? boxCentre(bb) : [b.x, b.y];
    const col = Math.max(0, Math.min(cols - 1, Math.floor((c[0] - b.x) / cellW + 1e-9)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor((c[1] - b.y) / cellH + 1e-9)));
    return row * cols + col;
  };

  const buckets: DesignObject[][] = Array.from({ length: cols * rows }, () => []);
  const hidden: DesignObject[] = [];
  for (const x of out.objects) (x.visible ? buckets[homeOf(x)] : hidden).push(x);

  // a cross at each seam corner, in every hoop that meets there, sewn first
  let marks = 0;
  if (o.marks) {
    const size = Math.max(1, Math.min(50, o.markSize));
    for (let i = 0; i < xs.length; i++) {
      for (let j = 0; j < ys.length; j++) {
        for (const [dc, dr] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ] as const) {
          const list = buckets[(j + dr) * cols + (i + dc)];
          if (!list.length) continue;
          const thread = list[0].thread || doc.threads[0]?.id;
          if (!thread) continue;
          list.unshift(registrationCross([xs[i], ys[j]], size, thread));
          marks++;
        }
      }
    }
  }

  // one group per section, named after its hoop; objects in a group already
  // keep it, nested in the hoop's
  const before = new Set(doc.objects.map((x) => x.id));
  const objects: DesignObject[] = [];
  const sections: HoopSection[] = [];
  const groupNames: Record<string, string> = { ...(out.groupNames ?? {}) };
  const groupParents: Record<string, string> = { ...(out.groupParents ?? {}) };
  for (let k = 0; k < buckets.length; k++) {
    const list = buckets[k];
    if (!list.length) continue;
    const name = sectionName(k % cols, Math.floor(k / cols), cols, rows);
    const g = list.length > 1 ? uid("g") : null;
    if (g) groupNames[g] = name;
    for (const x of list) {
      const nm = before.has(x.id) ? x.name : baseName(x.name);
      // a hoop holding one object has no group of its own (a group of one dissolves), so the hoop is in its name
      let y: DesignObject = { ...x, name: list.length > 1 ? nm : `${nm} · hoop ${k + 1}` };
      if (g) {
        if (y.group) groupParents[y.group] = g;
        else y = { ...y, group: g };
      }
      objects.push(y);
    }
    sections.push({ name, ids: list.map((x) => x.id) });
  }
  for (const x of hidden) objects.push(x);

  const result = pruneGroups({ ...out, objects, groupNames, groupParents });
  return { doc: result, sections, cut, whole, marks };
}
