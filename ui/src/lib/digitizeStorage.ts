// The storage keys the digitizer owns. Kept together so a reset removes all
// of them: pane and output were missed when they lived in two places.

export const DIGITIZE_KEYS = {
  settings: "yes.digitize.v2",
  pane: "yes.digitize.pane",
  output: "yes.digitize.output",
  cross: "yes.digitize.cross",
} as const;

/** Every key the digitizer writes, for clearing its state. */
export const DIGITIZE_STORAGE_KEYS: readonly string[] = Object.values(DIGITIZE_KEYS);
