// Issues from an object's stitch settings, whatever the design around it
// (too dense, zig-zag underlay without a contour, guided rows bunching
// where the guide bends), and from what a stretchy fabric shows (engine
// quality.rs). With the helpers the issue lists share: one issue for many
// objects, a fix that sets a stitch setting.

import type { DesignObject, PlanData, StitchDocument, StitchParams, Vec2 } from "../types";
import { nearestOnSubPath, type Nearest } from "./bezier";
import { flatten, objectCentre } from "./geometry";
import { fillRings } from "./denseIssues";
import type { Issue } from "./issues";
import { satinRails } from "./multicolorSatin";
import { dot } from "./vec";

/**
 * The densest spacing that sews well and the standard one a fix sets (mm):
 * the Dense and Normal presets of the stitch options. Fills: Ink/Stitch's
 * 0.25 mm rows. Satins: 0.4 mm, Madeira's density guide for No. 40 thread,
 * and no closer than 3/4 of it (the NOVAstitch Designer fork's limit). The
 * engine widens both for heavier thread (and some fabrics) itself, so the
 * value set is judged as it is, whatever the thread.
 */
const DENSE_SPACING = { fill: { min: 0.2, normal: 0.25 }, satin: { min: 0.3, normal: 0.4 } };

/** A guided fill's rows count as bunched closer than this share of their spacing (the same 3/4). */
const BUNCHED_ROWS = 0.75;

type StitchOf<T extends StitchParams["type"]> = Extract<StitchParams, { type: T }>;

/** A fix's change to one stitch type's settings (other objects stay as they are). */
export const setStitch =
  <T extends StitchParams["type"]>(type: T, values: Partial<StitchOf<T>>) =>
  (x: DesignObject): DesignObject =>
    x.stitch.type === type ? { ...x, stitch: { ...x.stitch, ...values } as StitchParams } : x;

/** A satin's mean width: its width with one centre line, else between its two rails. */
export function satinWidth(o: DesignObject): number | null {
  if (o.stitch.type !== "satin") return null;
  if (o.paths.filter((p) => p.nodes.length >= 2).length === 1) return o.stitch.width;
  const rails = satinRails(o);
  if (!rails) return null;
  const [a, b] = rails;
  return a.length ? a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / a.length : null;
}

/** The names of a few objects, then how many more. */
const someNames = (xs: { o: DesignObject; width: number }[]) =>
  xs
    .slice(0, 3)
    .map(({ o, width }) => `${o.name} ${width.toFixed(1)} mm`)
    .join(", ") + (xs.length > 3 ? ` and ${xs.length - 3} more` : "");

/**
 * One issue for several objects of a kind (the first one locates it), with
 * a fix for all of them. `detail` gets whether there is one, and the names
 * and widths of the first few.
 */
export function groupIssue(
  kind: string,
  xs: { o: DesignObject; width: number }[],
  level: Issue["level"],
  title: [one: string, many: string],
  detail: (one: boolean, names: string) => string,
  fix: { label: string; apply: (o: DesignObject) => DesignObject },
): Issue[] {
  if (!xs.length) return [];
  const one = xs.length === 1;
  const ids = new Set(xs.map((x) => x.o.id));
  return [
    {
      id: `${kind}:${xs[0].o.id}`,
      objId: xs[0].o.id,
      level,
      title: one ? title[0] : title[1],
      detail: detail(one, someNames(xs)),
      at: objectCentre(xs[0].o),
      fix: { label: one ? fix.label : `${fix.label} (${xs.length})`, apply: fix.apply, scope: (x) => ids.has(x.id) },
    },
  ];
}

/**
 * Satins whose underlay, set by hand, is a zig-zag without a contour: with
 * nothing sewn along the edges first, the zig-zag pulls them in and the
 * cover's edges come out uneven. A contour (a run just inside each edge)
 * holds them; automatic underlay never sews a zig-zag without one
 * (engine underlay.rs), nor does the NOVAstitch Designer fork's check
 * (after the Punch textbook). 3D satins choose their own underlay.
 */
export function zigzagIssues(doc: StitchDocument): Issue[] {
  const zigzagOnly = (st: StitchParams) => st.type === "satin" && !st.underlayAuto && st.zigzagUnderlay && !st.contourUnderlay && !st.foam && !st.layered;
  const set = doc.objects
    .filter((o) => o.visible && !o.locked && zigzagOnly(o.stitch))
    .map((o) => ({ o, width: satinWidth(o) ?? 0 }))
    .sort((a, b) => b.width - a.width);
  return groupIssue(
    "zigzagOnly",
    set,
    "info",
    ["Zig-zag underlay only", "Zig-zag underlay only"],
    (one, names) =>
      `${one ? "This satin sews" : `${set.length} satins sew`} a zig-zag underlay with nothing along ${one ? "its" : "their"} edges (${names}). The zig-zag pulls the edges in, so the satin's sides can come out uneven. A contour underlay, a run just inside each edge, holds them straight.`,
    { label: "Add contour underlay", apply: setStitch("satin", { contourUnderlay: true }) },
  );
}

/** Where `o` begins and ends so that its rows advance away from `at` along `dir`: its outline's point nearest `at`, and the furthest one along `dir`. */
function startAtEdge(o: DesignObject, at: Vec2, dir: Vec2): DesignObject {
  const pts = fillRings(o).flat();
  const near = o.paths
    .filter((sp) => sp.closed)
    .map((sp) => nearestOnSubPath(sp, at))
    .reduce<Nearest | null>((a, n) => (n && (!a || n.d < a.d) ? n : a), null);
  if (!pts.length || !near) return o;
  const far = pts.reduce((a, p) => (dot(p, dir) > dot(a, dir) ? p : a));
  return { ...o, start: near.p, end: far };
}

/** The design with object `id` moved to just after object `after` in the sewing order. */
function sewAfter(d: StitchDocument, id: string, after: string): StitchDocument {
  const o = d.objects.find((x) => x.id === id);
  if (!o || !d.objects.some((x) => x.id === after)) return d;
  const rest = d.objects.filter((x) => x.id !== id);
  const k = rest.findIndex((x) => x.id === after);
  return { ...d, objects: [...rest.slice(0, k + 1), o, ...rest.slice(k + 1)] };
}

/**
 * Does a start point decide which way this fill's rows go? Not in a one-way
 * tatami sewn over an underlay: there the rows go on from where the
 * underlay ends (engine fill.rs), so a fix that moves its start would not
 * turn them round.
 */
function startTurnsRows(o: DesignObject, underlaid: boolean): boolean {
  const st = o.stitch;
  return !(underlaid && st.type === "fill" && st.method === "tatami" && (st.tatamiRoute ?? "oneWay") === "oneWay" && !st.centerOut);
}

/**
 * What a stretchy fabric shows (engine quality.rs, on knit, piqué, fleece,
 * towel and sheer only; after the NOVAstitch Designer fork's checks, from
 * the Punch textbook): touching fills whose rows are sewn towards each
 * other push the fabric into the edge they share, and an outline sewn long
 * after its shape lands beside it once the fabric has shifted.
 * `underlaid`: does object i sew an underlay (the plan's).
 */
export function stretchIssues(doc: StitchDocument, q: NonNullable<PlanData["quality"]>, underlaid: (i: number) => boolean = () => false): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<number>();
  for (const f of q.facingFills ?? []) {
    const [a, b] = [doc.objects[f.first], doc.objects[f.second]];
    if (!a || !b || seen.has(f.second)) continue;
    seen.add(f.second);
    const [ca, cb] = [objectCentre(a), objectCentre(b)];
    const len = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]) || 1;
    const away: Vec2 = [(cb[0] - ca[0]) / len, (cb[1] - ca[1]) / len];
    const fixable = startTurnsRows(b, underlaid(f.second));
    out.push({
      id: `facing:${b.id}`,
      objId: b.id,
      level: "warning",
      title: "Fills sewn towards each other",
      detail: `${a.name} and ${b.name} are both sewn towards the edge they share. On stretchy fabric each fill pushes the fabric ahead of it, so it bunches into that edge: it puckers there and a gap can open between them. ${fixable ? `Starting ${b.name} at that edge` : `Sewing ${b.name} from that edge outwards`} pushes both the same way.`,
      at: f.at,
      ...(fixable ? { fix: { label: "Start at the shared edge", apply: (x: DesignObject) => startAtEdge(x, f.at, away) } } : {}),
    });
  }
  for (const r of q.outlinesApart ?? []) {
    const [shape, line] = [doc.objects[r.shape], doc.objects[r.line]];
    if (!shape || !line) continue;
    out.push({
      id: `outlineApart:${line.id}`,
      objId: line.id,
      level: "warning",
      title: "Outline sewn apart from its shape",
      detail: `${r.between === 1 ? "Another object is" : `${r.between} other objects are`} sewn between ${shape.name} and its outline ${line.name}. On stretchy fabric the fabric shifts in the meantime, so the outline can land beside the shape's edge and leave a gap. Sewing the outline right after its shape keeps them together — Optimise does that for every outline while Outlines with their shape is ticked.`,
      at: line.paths[0]?.nodes[0]?.p ?? objectCentre(line),
      fix: { label: "Sew right after its shape", doc: (d) => sewAfter(d, line.id, shape.id) },
    });
  }
  return out;
}

/**
 * How close a guided fill's rows come where its guide bends, and where. With
 * Copies every row is the guide shifted straight across its ends' line
 * (engine inkfills.rs `guided`), so where the guide runs at an angle θ to
 * that line the rows lie cos θ of the spacing apart. Only the part of the
 * guide over the shape counts. Null: no closer than BUNCHED_ROWS of it.
 */
const bunchCache = new WeakMap<DesignObject, { gap: number; at: Vec2 } | null>();
function bunchedRows(o: DesignObject): { gap: number; at: Vec2 } | null {
  const st = o.stitch;
  if (st.type !== "fill" || st.method !== "guided" || (st.guidedStrategy ?? "copy") !== "copy" || !st.guide) return null;
  if (bunchCache.has(o)) return bunchCache.get(o)!;
  const pts = flatten(st.guide, 24);
  const [a, z] = [pts[0], pts[pts.length - 1]];
  const len = a && z ? Math.hypot(z[0] - a[0], z[1] - a[1]) : 0;
  let r: { gap: number; at: Vec2 } | null = null;
  if (len > 1e-6) {
    const u: Vec2 = [(z[0] - a[0]) / len, (z[1] - a[1]) / len];
    const along = (p: Vec2) => p[0] * u[0] + p[1] * u[1];
    const across = (p: Vec2) => p[1] * u[0] - p[0] * u[1];
    const xs = fillRings(o).flat().map(along);
    const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
    let best = 1;
    let at: Vec2 = a;
    // the guide as a function along its ends' line (back-tracking parts left out, as the engine does)
    let prev = a;
    for (const p of pts.slice(1)) {
      const dx = along(p) - along(prev);
      if (dx <= 1e-6) continue;
      if (Math.max(along(prev), along(p)) >= lo && Math.min(along(prev), along(p)) <= hi) {
        const cos = dx / Math.hypot(dx, across(p) - across(prev));
        if (cos < best) [best, at] = [cos, [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2]];
      }
      prev = p;
    }
    if (best < BUNCHED_ROWS) r = { gap: st.rowSpacing * best, at };
  }
  bunchCache.set(o, r);
  return r;
}

/** A satin or fill set denser than sews well (satins over 3D foam are dense on purpose). */
function tooDense(st: StitchParams): Omit<Issue, "id" | "objId" | "at" | "level"> | null {
  if (st.type === "satin" && st.method === "satin" && !st.foam && st.spacing < DENSE_SPACING.satin.min) {
    const v = DENSE_SPACING.satin.normal;
    return {
      title: "Very dense satin",
      detail: `Spacing ${st.spacing} mm packs the stitches so tightly that they pile up: the column turns stiff and can break thread and needles.`,
      fix: { label: `Set ${v} mm`, apply: setStitch("satin", { spacing: v }) },
    };
  }
  if (st.type === "fill" && (st.method === "tatami" || st.method === "contour" || st.method === "spiral") && st.rowSpacing < DENSE_SPACING.fill.min) {
    const v = DENSE_SPACING.fill.normal;
    return {
      title: "Very dense fill",
      detail: `Row spacing ${st.rowSpacing} mm can make the fabric stiff and break needles.`,
      fix: { label: `Set ${v} mm`, apply: setStitch("fill", { rowSpacing: v }) },
    };
  }
  return null;
}

/** A satin or fill set denser than sews well, or guided rows bunching where the guide bends (`at`: the object's middle). */
export function settingIssues(o: DesignObject, at: Vec2): Omit<Issue, "id" | "objId">[] {
  const out: Omit<Issue, "id" | "objId">[] = [];
  const st = o.stitch;
  const bunched = bunchedRows(o);
  if (bunched && st.type === "fill") {
    const gap = +bunched.gap.toFixed(2);
    const tight = bunched.gap < DENSE_SPACING.fill.min;
    out.push({
      level: tight ? "warning" : "info",
      title: "Rows bunch where the guide bends",
      detail: `Every row is a copy of the guide line shifted across, so where the guide turns steeply the rows come as close as ${gap} mm instead of ${st.rowSpacing} mm. That part sews denser and stiffer than the rest${tight ? ", dense enough to break needles" : ""}. Parallel rows keep the same distance all along.`,
      at: bunched.at,
      fix: { label: "Use parallel rows", apply: setStitch("fill", { guidedStrategy: "parallel" }) },
    });
  }
  const dense = tooDense(st);
  if (dense) out.push({ ...dense, level: "warning", at });
  return out;
}
