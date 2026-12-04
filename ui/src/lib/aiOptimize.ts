// AI optimise: asks a language model which stitch settings this design would
// sew better with, and checks its answer before anything changes. The model
// may only touch the settings listed here for each stitch type, inside their
// ranges — an answer naming anything else is dropped, not trusted.
//
// The changes it makes are recorded as set by hand (lib/fabricPresets), so a
// fabric preset or calibration leaves them alone afterwards.

import type { DesignObject, StitchDocument, StitchParams } from "../types";
import { objectBounds } from "./geometry";
import { byHand } from "./fabricPresets";

/** A setting the model may change, with the range a sane value sits in. */
export interface FieldSpec {
  key: string;
  label: string;
  kind: "number" | "boolean";
  min?: number;
  max?: number;
  unit?: string;
}

/** What each stitch type lets the model tune. */
export const AI_FIELDS: Record<"fill" | "satin" | "running", FieldSpec[]> = {
  fill: [
    { key: "rowSpacing", label: "Row spacing", kind: "number", min: 0.2, max: 1.2, unit: "mm" },
    { key: "maxStitchLength", label: "Longest stitch", kind: "number", min: 2, max: 10, unit: "mm" },
    { key: "angle", label: "Row angle", kind: "number", min: 0, max: 179, unit: "°" },
    { key: "underlay", label: "Underlay", kind: "boolean" },
  ],
  satin: [
    { key: "spacing", label: "Spacing", kind: "number", min: 0.25, max: 0.8, unit: "mm" },
    { key: "pullComp", label: "Pull compensation", kind: "number", min: 0, max: 1, unit: "mm" },
    { key: "centerWalk", label: "Centre walk", kind: "boolean" },
    { key: "contourUnderlay", label: "Contour underlay", kind: "boolean" },
    { key: "zigzagUnderlay", label: "Zig-zag underlay", kind: "boolean" },
  ],
  running: [
    { key: "length", label: "Stitch length", kind: "number", min: 1, max: 8, unit: "mm" },
    { key: "repeats", label: "Passes", kind: "number", min: 0, max: 4 },
    { key: "beanRepeats", label: "Bean passes", kind: "number", min: 0, max: 4 },
  ],
};

type Tunable = keyof typeof AI_FIELDS;

const tunable = (o: DesignObject): Tunable | null =>
  o.stitch.type === "fill" || o.stitch.type === "satin" || o.stitch.type === "running" ? o.stitch.type : null;

/** One change the model suggests: a setting, its value now and its value then. */
export interface AiChange {
  objectId: string;
  object: string;
  key: string;
  label: string;
  unit?: string;
  from: number | boolean;
  to: number | boolean;
  why: string;
}

export interface AiReply {
  summary: string;
  changes: AiChange[];
}

const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

/** What the model is told, in the brief's objects: the settings each stitch type has. */
export function designBrief(doc: StitchDocument) {
  const shown = doc.objects.filter((o) => o.visible !== false).slice(0, 80);
  const thread = (doc.options as { threadWeight?: number } | undefined)?.threadWeight;
  return {
    hoop: { name: doc.hoop.name, width: round(doc.hoop.width, 1), height: round(doc.hoop.height, 1) },
    fabric: doc.fabric,
    threadWeight: thread ?? 40,
    objects: shown.map((o) => {
      const t = tunable(o);
      const st = o.stitch as unknown as Record<string, unknown>;
      const box = objectBounds(o);
      return {
        id: o.id,
        name: o.name,
        stitch: o.stitch.type,
        size: { width: round(box?.w ?? 0, 1), height: round(box?.h ?? 0, 1) },
        locked: !!o.locked,
        settings: Object.fromEntries(
          (t ? AI_FIELDS[t] : []).map((f) => [f.key, f.kind === "boolean" ? !!st[f.key] : typeof st[f.key] === "number" ? st[f.key] : null]),
        ),
      };
    }),
    leftOut: doc.objects.length - shown.length,
  };
}

export const AI_SYSTEM = `You are an embroidery digitizing expert. The maker's design comes as JSON: the hoop in mm, the fabric, the thread weight (No. 40 is the standard) and every object with its stitch type, its size in mm and its current settings.

Suggest only changes to the settings listed for an object's stitch type. Sound practice to work from:
- Tatami fill rows 0.35-0.5 mm with No. 40 thread; tighter (0.3-0.35) on towels, fleece and terry, looser (0.5) on caps and heavy woven fabric. Underlay on for fills.
- Satin spacing 0.35-0.45 mm, pull compensation about 0.2 mm on stable fabric and 0.5-0.8 mm on knits and anything that stretches. Centre walk and contour underlay on for columns wider than 8 mm, off for hairlines. Zig-zag underlay for wide, flat columns.
- Running lines 2-3 mm stitches; three passes when a line needs to read as a thicker stroke.
- Locked objects stay as they are. Never suggest a value an object already has.
- Fabric names: cotton, polyester, denim, knit, pique, fleece, towel, sheer, silk, canvas, leather, felt, cap.

Answer with JSON only, no text around it:
{"summary": "one or two sentences on what would improve the design", "changes": [{"object": "<the object's id>", "setting": "<a listed setting>", "value": <number, or true/false>, "why": "why, in a few words"}]}

At most 12 changes, the ones that matter most. An empty list is right when the design is already sound.`;

export const userPrompt = (brief: unknown) => `${JSON.stringify(brief, null, 1)}\n\nWhich stitch settings would this design sew better with?`;

/** The JSON object in an answer, up to the last brace (fences and prose around it are dropped). */
function enclosed(text: string): string | null {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  return from >= 0 && to > from ? text.slice(from, to + 1) : null;
}

/** A number inside the setting's range (two decimals), or null when it isn't one. */
function inRange(v: unknown, spec: FieldSpec): number | null {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n)) return null;
  const lo = spec.min ?? -Infinity;
  const hi = spec.max ?? Infinity;
  return round(Math.min(hi, Math.max(lo, n)));
}

const truthy = (v: unknown) => v === true || v === 1 || v === "true" || v === "on" || v === "yes";

/**
 * The model's answer as checked changes: only settings that stitch type has,
 * inside their ranges, on objects that are there and not locked; each object
 * and setting once. Throws when the answer is not JSON at all.
 */
export function parseAiReply(text: string, doc: StitchDocument): AiReply {
  const json = enclosed(text);
  if (!json) throw new Error("the answer held no JSON to read");
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("the answer was not valid JSON");
  }
  if (!raw || typeof raw !== "object") throw new Error("the answer was not JSON");
  const reply = raw as { summary?: unknown; changes?: unknown };
  const summary = typeof reply.summary === "string" ? reply.summary.trim().slice(0, 800) : "";
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const seen = new Set<string>();
  const changes: AiChange[] = [];
  for (const item of (Array.isArray(reply.changes) ? reply.changes : []).slice(0, 60)) {
    if (!item || typeof item !== "object") continue;
    const c = item as { object?: unknown; setting?: unknown; value?: unknown; why?: unknown };
    const o = byId.get(typeof c.object === "string" ? c.object : "");
    if (!o || o.locked) continue;
    const t = tunable(o);
    const spec = t ? AI_FIELDS[t].find((f) => f.key === c.setting) : undefined;
    if (!spec) continue;
    const now = (o.stitch as unknown as Record<string, unknown>)[spec.key];
    const to = spec.kind === "boolean" ? truthy(c.value) : inRange(c.value, spec);
    if (to === null || to === now) continue;
    const seenKey = `${o.id}:${spec.key}`;
    if (seen.has(seenKey)) continue;
    seen.add(seenKey);
    changes.push({
      objectId: o.id,
      object: o.name,
      key: spec.key,
      label: spec.label,
      unit: spec.unit,
      from: typeof now === "number" || typeof now === "boolean" ? now : spec.kind === "boolean" ? false : 0,
      to,
      why: typeof c.why === "string" ? c.why.trim().slice(0, 240) : "",
    });
  }
  return { summary, changes };
}

/** The design with `changes` applied, recorded as set by hand. */
export function applyAiChanges(doc: StitchDocument, changes: AiChange[]): StitchDocument {
  const byObject = new Map<string, AiChange[]>();
  for (const c of changes) byObject.set(c.objectId, [...(byObject.get(c.objectId) ?? []), c]);
  return {
    ...doc,
    objects: doc.objects.map((o) => {
      const list = byObject.get(o.id);
      if (!list?.length) return o;
      const patch = Object.fromEntries(list.map((c) => [c.key, c.to]));
      return byHand(
        { ...o, stitch: { ...o.stitch, ...patch } as StitchParams },
        list.map((c) => c.key),
      );
    }),
  };
}

/** A value as the dialog shows it: "0.4 mm", "on". */
export const showValue = (v: number | boolean, unit?: string) => (typeof v === "boolean" ? (v ? "on" : "off") : `${+v.toFixed(2)}${unit ? ` ${unit}` : ""}`);
