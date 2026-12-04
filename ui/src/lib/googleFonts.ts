// Google Fonts (Fonts ▸ Google fonts).
//
// The catalogue is bundled (public/google-fonts/index.json, written by
// scripts/bundle-google-fonts.mjs): every family with the file it is
// downloaded from in the google/fonts repository, pinned to a commit. Picking
// a family fetches that file from raw.githubusercontent.com — the repository
// allows the browser to read it — and stores it like an imported TTF, so it is
// in Outline fonts from then on and is kept on this device.

import { importFontFile } from "./fonts";
import type { FontEntry } from "./fonts";

/** Row of public/google-fonts/index.json. */
export interface GoogleFontRow {
  id: string;
  name: string;
  /** Sans serif, Serif, Display, Handwriting, Monospace. */
  category: string;
  /** Folder in the google/fonts repository. */
  dir: string;
  /** The file downloaded for this family (its Regular, or its variable font). */
  file: string;
  license: string;
}

export interface GoogleFontIndex {
  source: string;
  commit: string;
  fonts: GoogleFontRow[];
}

const BASE = "/google-fonts";

let indexP: Promise<GoogleFontIndex> | null = null;
export function googleFontIndex(): Promise<GoogleFontIndex> {
  if (!indexP) {
    indexP = fetch(`${BASE}/index.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`The Google Fonts catalogue is missing (${r.status})`);
        return r.json() as Promise<GoogleFontIndex>;
      })
      .catch((e) => {
        indexP = null;
        throw e;
      });
  }
  return indexP;
}

/** The catalogue rows by their font key, for the picker's downloads. */
const rows = new Map<string, GoogleFontRow & { commit: string }>();

/**
 * The catalogue as font entries. `installed` holds the imported fonts' file
 * names: a family already downloaded shows as installed and is picked from
 * Outline fonts.
 */
export async function googleFontList(installed: Set<string>): Promise<FontEntry[]> {
  const ix = await googleFontIndex();
  rows.clear();
  for (const f of ix.fonts) rows.set(`gfont:${f.id}`, { ...f, commit: ix.commit });
  return ix.fonts.map((f) => ({
    key: `gfont:${f.id}`,
    name: f.name,
    kind: "outline" as const,
    source: "download" as const,
    download: "google",
    installed: installed.has(f.file),
    file: f.file,
    description: f.category,
    license: f.license,
    url: `https://github.com/google/fonts/tree/${ix.commit}/${f.dir}`,
  }));
}

/**
 * Download a family and store it as an imported font; returns its font key
 * (`file:<name>.ttf`). Throws when the file is not a font opentype.js can read.
 */
export async function downloadGoogleFont(key: string): Promise<string> {
  const row = rows.get(key);
  if (!row) throw new Error("That font is not in the catalogue — reopen the font list");
  const r = await fetch(`https://raw.githubusercontent.com/google/fonts/${row.commit}/${row.dir}/${row.file}`);
  if (!r.ok) throw new Error(`${row.name}: the download failed (${r.status})`);
  return importFontFile(row.file, new Uint8Array(await r.arrayBuffer()));
}
