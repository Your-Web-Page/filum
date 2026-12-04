// Naming several objects or groups at once: "Badge 1", "Badge 2" … Pure
// functions; the dialog works out the units and the store applies the names.

export type RenameKind = "object" | "group";

export interface RenameUnit {
  kind: RenameKind;
  id: string;
  name: string;
}

export interface RenameOptions {
  /** The name the numbers follow ("Badge" → "Badge 1", "Badge 2"). */
  base: string;
  /** The first number. */
  start: number;
  /** Add a number (off: every unit gets the base name). */
  number: boolean;
}

/** "Badge 3" → "Badge"; a name without a trailing number is kept as it is. */
export function baseNameOf(name: string): string {
  const base = name.replace(/[\s_-]*\d+$/, "").trim();
  return base || name.trim() || "Object";
}

/** The dialog's starting name: the first unit's name without its number. */
export const startingBase = (units: readonly RenameUnit[]): string => (units.length ? baseNameOf(units[0].name) : "Object");

/**
 * The new names, in the units' order. One unit keeps the plain base name;
 * several are numbered from `start`.
 */
export function renamePlan(units: readonly RenameUnit[], opt: RenameOptions): RenameUnit[] {
  const base = opt.base.trim() || "Object";
  const start = Math.max(0, Math.round(Number.isFinite(opt.start) ? opt.start : 1));
  return units.map((u, i) => ({ ...u, name: opt.number && units.length > 1 ? `${base} ${start + i}` : base }));
}

/**
 * The units in sewing order: `first` gives each unit's first object in the
 * design's stitch order (a group stands where its first object does).
 */
export function inSewingOrder(units: readonly RenameUnit[], first: ReadonlyMap<string, number>): RenameUnit[] {
  return [...units].sort((a, b) => (first.get(a.id) ?? 0) - (first.get(b.id) ?? 0));
}

/** The first few names, and how many more there are, for the preview. */
export function renamePreview(plan: readonly RenameUnit[], max = 4): { names: string[]; more: number } {
  return { names: plan.slice(0, max).map((u) => u.name), more: Math.max(0, plan.length - max) };
}
