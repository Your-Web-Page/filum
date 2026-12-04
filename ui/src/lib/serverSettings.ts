// The editor's settings — preferences, tool options, the panel layout and the
// rest of its browser storage — are kept in the container's folder too: they
// survive an update or a rebuild, and every browser opening the same container
// starts from them (main.tsx reads them before the editor loads).
import { readStoredSettings, serverAvailable, writeStoredSettings } from "./serverFiles";

/** The keys the editor keeps in its browser storage (lib/storage writes them). */
const PREFIX = "filum.";

let timer: ReturnType<typeof setTimeout> | undefined;

/** What the editor has saved in this browser, for the folder to keep. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const value = localStorage.getItem(key);
    if (value != null) out[key] = value;
  }
  return out;
}

/**
 * Take the settings the folder has, before the editor loads. Nothing saved
 * there yet: the settings from this browser are sent up instead, so the next
 * start finds them.
 */
export async function hydrateSettings(): Promise<void> {
  if (!(await serverAvailable())) return;
  let saved: Record<string, string> | null = null;
  try {
    saved = await readStoredSettings();
  } catch {
    return;
  }
  if (!saved) return void push();
  for (const [key, value] of Object.entries(saved)) {
    if (!key.startsWith(PREFIX) || typeof value !== "string") continue;
    try {
      localStorage.setItem(key, value);
    } catch {
      // a full or blocked storage: the editor starts on what it can keep
    }
  }
}

/**
 * A setting changed (`key` is what changed): the folder's copy follows, once
 * for a burst of changes. Only the editor's own keys are sent.
 */
export function mirrorSetting(key: string): void {
  if (!key.startsWith(PREFIX)) return;
  clearTimeout(timer);
  timer = setTimeout(() => void push(), 500);
}

async function push(): Promise<void> {
  if (!(await serverAvailable())) return;
  try {
    await writeStoredSettings(snapshot());
  } catch {
    // the browser kept the setting anyway; the next change sends them all again
  }
}
