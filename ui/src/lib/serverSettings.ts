// The editor's settings — preferences, tool options, the panel layout and the
// rest of its browser storage — are kept in the container's folder too: they
// survive an update or a rebuild, and every browser opening the same container
// starts from them (main.tsx reads them before the editor loads).
import { CLOUD_AUTH_KEY, CLOUD_SERVER_KEY, storedCloudAccountKey } from "./cloudAuth";
import { readStoredSettings, serverAvailable, writeStoredSettings } from "./serverFiles";

/** The keys the editor keeps in its browser storage (lib/storage writes them). */
const PREFIX = "yes.";
// The cloud token and the server choice belong to this device, not to the
// shared settings file. Sending the token there would let any signed-in user
// read it from /api/settings.
const PRIVATE = new Set([CLOUD_AUTH_KEY, CLOUD_SERVER_KEY, "yes.settingsOwner"]);
// The autosave is a per-account recovery copy of open designs, not a setting:
// it stays on the device and must not be copied into another account's file.
const AUTOSAVE = "yes.autosave";
const isAutosave = (key: string) => key === AUTOSAVE || key.startsWith(`${AUTOSAVE}.`);
const OWNER_KEY = "yes.settingsOwner";

/** Drop this browser's editor settings when a different account signs in; its own file follows. */
function clearForeignSettings(owner: string | null): void {
  const held = localStorage.getItem(OWNER_KEY);
  if (!held || !owner || held === owner) return;
  const drop: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX) || PRIVATE.has(key) || isAutosave(key)) continue;
    drop.push(key);
  }
  for (const key of drop) localStorage.removeItem(key);
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** What the editor has saved in this browser, for the folder to keep. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX) || PRIVATE.has(key) || isAutosave(key)) continue;
    const value = localStorage.getItem(key);
    if (value != null) out[key] = value;
  }
  return out;
}

/**
 * Take the settings the account's folder has, before the editor loads. Another
 * account's browser settings are dropped first; an empty account file is only
 * seeded from settings that already belong to this account.
 */
export async function hydrateSettings(): Promise<void> {
  const owner = storedCloudAccountKey();
  clearForeignSettings(owner);
  if (!owner) return;
  if (!(await serverAvailable())) return;
  let saved: Record<string, string> | null = null;
  try {
    saved = await readStoredSettings();
  } catch {
    return;
  }
  if (!saved) {
    // Seed a new account's file only from settings this browser already held
    // for that account; never copy the previous account's local settings up.
    if (localStorage.getItem(OWNER_KEY) === owner) await push();
    localStorage.setItem(OWNER_KEY, owner);
    return;
  }
  for (const [key, value] of Object.entries(saved)) {
    if (!key.startsWith(PREFIX) || PRIVATE.has(key) || isAutosave(key) || typeof value !== "string") continue;
    try {
      localStorage.setItem(key, value);
    } catch {
      // a full or blocked storage: the editor starts on what it can keep
    }
  }
  localStorage.setItem(OWNER_KEY, owner);
}

/**
 * A setting changed (`key` is what changed): the folder's copy follows, once
 * for a burst of changes. Only the editor's own keys are sent.
 */
export function mirrorSetting(key: string): void {
  if (!key.startsWith(PREFIX) || PRIVATE.has(key) || isAutosave(key)) return;
  clearTimeout(timer);
  timer = setTimeout(() => void push(), 500);
}

async function push(): Promise<void> {
  const owner = storedCloudAccountKey();
  if (!owner || !(await serverAvailable())) return;
  try {
    await writeStoredSettings(snapshot());
    localStorage.setItem(OWNER_KEY, owner);
  } catch {
    // the browser kept the setting anyway; the next change sends them all again
  }
}
