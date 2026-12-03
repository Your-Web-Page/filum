// Fabric presets: per-fabric starting values the user can switch on for a
// design. Without one (the default) new objects start from Ink/Stitch's
// values: no pull compensation unless the fabric is calibrated.
//
//   Filum       Filum's values before 0.2.1: satins with centre-walk and
//               automatic underlay and 0.2 mm pull compensation, tatami with
//               0.4 mm rows and 3 mm stitches; the fabric adds pull
//               compensation on stretchy and pile fabrics (from published
//               digitizing guidance: T-shirt knit 0.35 mm, fleece 0.4 mm in
//               total on a satin).
//   NOVAstitch  the presets of the NOVAstitch Designer fork
//               (effepol/NOVAstitch-designer, module e): pull compensation
//               1 mm on knit and piqué, 0.5 mm on fleece; fills reach 0.4 mm
//               under their neighbours on stretchy fabrics and caps, 0.2 mm on
//               the others; contour underlay (0.5 mm in) on satins 2 mm and
//               wider.
//
// A fabric calibration still wins: its measured pull compensation replaces
// the preset's, and its expand is added to the preset's overlap.
//
// Settings set by hand stay: an edit in the stitch panels records the value
// in the object's `handEdited`, and putting a preset or a calibration on the
// design's objects leaves those settings alone for as long as the object
// still holds the value (after the NOVAstitch Designer fork's nova.edited,
// presets/apply.ts). Designs saved before have no record: their values all
// follow the preset, as they did.

import type { DesignObject, Fabric, FillParams, SatinParams, StitchDocument, StitchParams } from "../types";
import { FILUM_NEW_FILL, INK_SATIN, INK_TATAMI } from "./inkDefaults";
import { holds, same } from "./stitchDefaults";

export type PresetSet = "filum" | "nova";

export const PRESET_SETS: { id: PresetSet | "none"; label: string; hint: string }[] = [
  {
    id: "none",
    label: "Ink/Stitch (no compensation)",
    hint: "Matches Ink/Stitch's stitch output — no pull compensation unless you calibrate the fabric; new fills get automatic underlay where they're wide enough",
  },
  {
    id: "filum",
    label: "Filum",
    hint: "Filum's earlier defaults — centre-walk underlay on satins, 0.4 mm fill rows, and more pull compensation on stretchy and thick fabrics",
  },
  {
    id: "nova",
    label: "NOVAstitch",
    hint: "Pull compensation and fill overlap tuned per fabric (more on stretchy fabrics and caps), contour underlay on satins 2 mm and wider",
  },
];

/** Filum: pull compensation the fabric added to satins (on top of 0.2 mm) and fills (mm). */
const FILUM_PULL: Record<Fabric, number> = {
  cotton: 0,
  polyester: 0.1,
  denim: 0,
  knit: 0.15,
  sheer: 0.1,
  felt: 0.05,
  towel: 0.25,
  cap: 0.35,
  fleece: 0.2,
  pique: 0.15,
  leather: 0,
  canvas: 0,
  silk: 0,
};
const FILUM_SATIN = { centerWalk: true, underlayAuto: true, contourInset: 0.4, zigzagUnderlayInset: 0.6 };
const FILUM_TATAMI = { rowSpacing: 0.4, maxStitchLength: 3, underlayInset: 0.3, underlayStitchLength: 3, underlayAuto: true };

/** NOVAstitch: pull compensation (satins and fills) and fill overlap (mm). */
const NOVA: Record<Fabric, { pull: number; overlap: number }> = {
  cotton: { pull: 0, overlap: 0.2 },
  polyester: { pull: 0, overlap: 0.2 },
  denim: { pull: 0, overlap: 0.2 },
  knit: { pull: 1, overlap: 0.4 },
  sheer: { pull: 0, overlap: 0.4 },
  felt: { pull: 0, overlap: 0.2 },
  towel: { pull: 0, overlap: 0.4 },
  cap: { pull: 0, overlap: 0.4 },
  fleece: { pull: 0.5, overlap: 0.4 },
  pique: { pull: 1, overlap: 0.4 },
  leather: { pull: 0, overlap: 0.2 },
  canvas: { pull: 0, overlap: 0.2 },
  silk: { pull: 0, overlap: 0.2 },
};
/** NOVAstitch: satins this wide (mm) and wider get contour underlay. */
const NOVA_CONTOUR_FROM = 2;

/** Every setting a preset may set: what "Apply" puts back to Ink/Stitch's value when the preset in force doesn't set it. */
const SATIN_KEYS = ["pullComp", "centerWalk", "underlayAuto", "contourUnderlay", "contourInset", "zigzagUnderlayInset"] as const;
const FILL_KEYS = ["pullComp", "expand"] as const;
const TATAMI_KEYS = ["rowSpacing", "maxStitchLength", "underlayInset", "underlayStitchLength", "underlayAuto"] as const;

const INK: Record<string, unknown> = { ...INK_SATIN };
const INK_FILL: Record<string, unknown> = { ...INK_TATAMI, ...FILUM_NEW_FILL, expand: 0 };

export const presetSetOf = (doc: Pick<StitchDocument, "options">): PresetSet | undefined => doc.options?.presetSet;

const isTatami = (st: StitchParams) => st.type === "fill" && (st.method ?? "tatami") === "tatami" && !st.gradient && !st.ramp;

/** The settings a preset may set on this stitch (none on lines, appliqué …). */
function presetKeysOf(st: StitchParams): readonly string[] {
  if (st.type === "satin") return SATIN_KEYS;
  if (st.type === "fill") return isTatami(st) ? [...FILL_KEYS, ...TATAMI_KEYS] : FILL_KEYS;
  return [];
}

/** What a preset gives an object with this stitch (a satin by its width): only the settings it sets. */
export function presetValues(set: PresetSet | undefined, fabric: Fabric, st: StitchParams): Record<string, unknown> {
  if (!set) return {};
  if (st.type === "satin") {
    if (set === "filum") return { ...FILUM_SATIN, pullComp: +(0.2 + FILUM_PULL[fabric]).toFixed(2) };
    return { pullComp: NOVA[fabric].pull, contourInset: 0.5, contourUnderlay: st.width >= NOVA_CONTOUR_FROM };
  }
  if (st.type === "fill") {
    const tatami = isTatami(st);
    if (set === "filum") return { ...(tatami ? FILUM_TATAMI : {}), pullComp: FILUM_PULL[fabric] };
    return { pullComp: NOVA[fabric].pull, expand: NOVA[fabric].overlap };
  }
  return {};
}

/** In a few words, what the preset does on this fabric. */
export function presetSummary(set: PresetSet | undefined, fabric: Fabric): string {
  if (set === "filum") {
    const extra = FILUM_PULL[fabric];
    return `Filum preset: ${(0.2 + extra).toFixed(2)} mm pull compensation on satins${extra ? `, ${extra.toFixed(2)} mm on fills` : ""}, centre-walk underlay, 0.4 mm fill rows`;
  }
  if (set === "nova") {
    const n = NOVA[fabric];
    return `NOVAstitch preset: ${n.pull ? `${n.pull} mm pull compensation, ` : "no pull compensation, "}fills reach ${n.overlap} mm under their neighbours, contour underlay on satins from ${NOVA_CONTOUR_FROM} mm`;
  }
  return "";
}

type Calibrated = { satin?: Partial<SatinParams>; fill?: Partial<FillParams> };

/** The calibration on top of a preset's values: its pull compensation replaces the preset's, its expand adds to the overlap. */
function withCalibration(v: Record<string, unknown>, cal: Partial<SatinParams> | Partial<FillParams> | undefined): Record<string, unknown> {
  if (!cal) return v;
  const out: Record<string, unknown> = { ...v, ...cal };
  const exp = (cal as Record<string, unknown>).expand;
  if (typeof exp === "number" && typeof v.expand === "number") out.expand = +(v.expand + exp).toFixed(3);
  return out;
}

/** What new satins and fills start from: the preset in force, then the fabric's calibration. */
export function newObjectDefaults(doc: Pick<StitchDocument, "options" | "fabric">, calibrated: Calibrated): Calibrated {
  const set = presetSetOf(doc);
  const satin = withCalibration(presetValues(set, doc.fabric, { type: "satin", ...INK_SATIN, width: 3 } as StitchParams), calibrated.satin);
  const fill = withCalibration(presetValues(set, doc.fabric, { type: "fill", method: "tatami" } as StitchParams), calibrated.fill);
  return {
    ...(Object.keys(satin).length ? { satin: satin as Partial<SatinParams> } : {}),
    ...(Object.keys(fill).length ? { fill: fill as Partial<FillParams> } : {}),
  };
}

type Values = Record<string, unknown>;

/** The settings an object should hold under the preset in force (calibration on top); null: none for its stitch. */
export function presetTarget(doc: Pick<StitchDocument, "options" | "fabric">, st: StitchParams, calibrated: Calibrated): Values | null {
  const keys = presetKeysOf(st);
  if (!keys.length) return null;
  const base = st.type === "satin" ? INK : INK_FILL;
  const v = withCalibration(presetValues(presetSetOf(doc), doc.fabric, st), st.type === "satin" ? calibrated.satin : calibrated.fill);
  const out: Values = {};
  for (const k of keys) out[k] = k in v ? v[k] : base[k];
  // the calibration's push compensation on satins
  for (const [k, x] of Object.entries(v)) if (!(k in out)) out[k] = x;
  return out;
}

/** `o` with the values its stitch holds for `keys` recorded as set by hand (the settings a preset or calibration may set; others aren't recorded). */
export function byHand(o: DesignObject, keys: Iterable<string>): DesignObject {
  // the preset's settings, and the calibration's push compensation on satins
  const own = o.stitch.type === "satin" ? [...SATIN_KEYS, "pushComp"] : presetKeysOf(o.stitch);
  const st = o.stitch as unknown as Values;
  const add = [...keys].filter((k) => own.includes(k) && ["number", "boolean"].includes(typeof st[k]));
  if (!add.length) return o;
  // a value since changed otherwise (a new stitch type, a preset reset) is no longer by hand
  return withRecord(o, [...handEditedKeys(o), ...add]);
}

/** `o` recording the values it holds for `keys` (none: no record). */
function withRecord(o: DesignObject, keys: string[]): DesignObject {
  const st = o.stitch as unknown as Values;
  const rec = Object.fromEntries(keys.map((k) => [k, st[k] as number | boolean]));
  const { handEdited: _h, ...rest } = o;
  void _h;
  return keys.length ? { ...rest, handEdited: rec } : rest;
}

/** `o` given default `values` (the Ink/Stitch defaults button): those settings are no longer set by hand, so a preset may change them again. */
export function withDefaults(o: DesignObject, values: Record<string, unknown>): DesignObject {
  return withRecord(
    { ...o, stitch: { ...o.stitch, ...values } as StitchParams },
    handEditedKeys(o).filter((k) => !(k in values)),
  );
}

/** The settings `o` holds as set by hand: recorded, and still the value set. */
export function handEditedKeys(o: DesignObject): string[] {
  const st = o.stitch as unknown as Values;
  return Object.entries(o.handEdited ?? {})
    .filter(([k, v]) => same(st[k], v))
    .map(([k]) => k);
}

/** Settings set by hand that differ from what the preset (calibration on top) gives the object: what it keeps when the preset is applied. */
export function handEditsOffPreset(
  doc: Pick<StitchDocument, "options" | "fabric">,
  o: DesignObject,
  calibrated: Calibrated,
): { key: string; value: unknown; preset: unknown }[] {
  const t = presetTarget(doc, o.stitch, calibrated);
  if (!t) return [];
  return handEditedKeys(o)
    .filter((k) => k in t && !holds(o.stitch, k, t[k]))
    .map((k) => ({ key: k, value: (o.stitch as unknown as Values)[k], preset: t[k] }));
}

export interface PresetOptions {
  /** Also the settings set by hand (they go back to the preset's values and lose their record). */
  resetHandEdits?: boolean;
  /** Only the settings the calibration measures (pull and push compensation, the fill's overlap). */
  calibrationOnly?: boolean;
}

/**
 * What putting the preset (calibration on top) on the design's unlocked satins
 * and fills changes: per object the values it gets and the records it loses,
 * and how many values set by hand stay as they are.
 */
export function presetUpdates(doc: StitchDocument, calibrated: Calibrated, opts: PresetOptions = {}) {
  const changes = new Map<string, { values: Values; cleared: string[] }>();
  let kept = 0;
  for (const o of doc.objects) {
    let t = presetTarget(doc, o.stitch, calibrated);
    if (o.locked || !t) continue;
    if (opts.calibrationOnly) {
      const cal: Values = (o.stitch.type === "satin" ? calibrated.satin : calibrated.fill) ?? {};
      t = Object.fromEntries(Object.entries(t).filter(([k]) => k in cal));
    }
    const hand = handEditedKeys(o).filter((k) => k in t);
    const values: Values = {};
    for (const [k, x] of Object.entries(t)) {
      if (holds(o.stitch, k, x)) continue;
      if (hand.includes(k) && !opts.resetHandEdits) kept++;
      else values[k] = x;
    }
    const cleared = opts.resetHandEdits ? hand : [];
    if (Object.keys(values).length || cleared.length) changes.set(o.id, { values, cleared });
  }
  return { changes, kept };
}

/** The satins and fills in the design that don't hold the preset's values (with the calibration on top), the values set by hand aside unless `opts` says. */
export function objectsOffPreset(doc: StitchDocument, calibrated: Calibrated, opts: PresetOptions = {}): string[] {
  return [...presetUpdates(doc, calibrated, opts).changes.keys()];
}

/** Every unlocked satin and fill given the preset's values (Ink/Stitch's where it sets none), the calibration on top; the values set by hand stay unless `opts` says. */
export function applyPresetToObjects(doc: StitchDocument, calibrated: Calibrated, opts: PresetOptions = {}): StitchDocument {
  const { changes } = presetUpdates(doc, calibrated, opts);
  if (!changes.size) return doc;
  return {
    ...doc,
    objects: doc.objects.map((o) => {
      const c = changes.get(o.id);
      if (!c) return o;
      const next = { ...o, stitch: { ...o.stitch, ...c.values } as StitchParams };
      return c.cleared.length
        ? withRecord(
            next,
            handEditedKeys(o).filter((k) => !c.cleared.includes(k)),
          )
        : next;
    }),
  };
}

/** The objects `ids` with their settings set by hand (`keys` of them, else all) back to the preset's values, no longer recorded. */
export function resetHandEdits(doc: StitchDocument, ids: string[], calibrated: Calibrated, keys?: string[]): StitchDocument {
  const sel = new Set(ids);
  let changed = false;
  const objects = doc.objects.map((o) => {
    const hand = handEditedKeys(o);
    const reset = keys ? hand.filter((k) => keys.includes(k)) : hand;
    if (!sel.has(o.id) || !reset.length) return o;
    changed = true;
    const t = presetTarget(doc, o.stitch, calibrated) ?? {};
    const values = Object.fromEntries(reset.filter((k) => k in t).map((k) => [k, t[k]]));
    return withRecord(
      { ...o, stitch: { ...o.stitch, ...values } as StitchParams },
      hand.filter((k) => !reset.includes(k)),
    );
  });
  return changed ? { ...doc, objects } : doc;
}
