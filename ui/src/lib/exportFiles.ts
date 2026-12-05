// Export targets beyond a single machine file: pictures (realistic / simple
// PNG), thread list, and several files at once in a ZIP (with repeat tiles).

import { engine } from "../engine/client";
import { useStore } from "../store";
import type { ExportOptions, StitchDocument } from "../types";
import { PICTURE_DEFAULTS, planPng, type PictureBackground } from "./planImage";
import { saveFile } from "./platform";
import { zip } from "./zip";
import { projectBytes } from "./projectFile";
import { cleanFileName } from "./machines";
import { designSections, sectionDoc, sectionFileBase } from "./sections";

/** Picture targets and thread list (not engine formats). */
export const PNG_TARGETS = ["png_realistic", "png_simple"] as const;
export const isPicture = (t: string) => (PNG_TARGETS as readonly string[]).includes(t);

/** Formats that are not a machine file: projects, data files and pictures. */
const NOT_MACHINE = new Set(["yes", "yes", "svg", "csv", "txt", "col", "edr", "inf", "threadlist", ...PNG_TARGETS]);

/** A format an embroidery machine reads. */
export const isMachineFormat = (ext: string) => !NOT_MACHINE.has(ext);

export interface PictureSettings {
  dpiRealistic: number;
  dpiSimple: number;
  /** Stitch line width for simple PNG preview (mm, default 0.3). */
  lineWidth: number;
  background: PictureBackground;
}

export const PICTURE_SETTINGS: PictureSettings = {
  dpiRealistic: PICTURE_DEFAULTS.dpi,
  dpiSimple: PICTURE_DEFAULTS.dpi,
  lineWidth: PICTURE_DEFAULTS.lineWidth,
  background: "transparent",
};

/** The file extension a target is saved with. */
export const targetExtension = (t: string) => (isPicture(t) ? "png" : t === "threadlist" ? "txt" : t);

/**
 * File name of a target. In a ZIP: `name.ext`, `name_threadlist.txt`,
 * `name_realistic.png`, `name_simple.png`; on its own a picture is just
 * `name.png`.
 */
export function targetFileName(t: string, name: string, inZip: boolean): string {
  if (t === "threadlist") return `${name}${inZip ? "_threadlist" : ""}.txt`;
  if (t === "png_realistic") return `${name}${inZip ? "_realistic" : ""}.png`;
  if (t === "png_simple") return `${name}${inZip ? "_simple" : ""}.png`;
  return `${name}.${t}`;
}

/** Bytes of one target. */
export async function targetBytes(doc: StitchDocument, t: string, opts: ExportOptions, pics: PictureSettings): Promise<Uint8Array> {
  if (isPicture(t)) {
    const plan = await engine.exportPlan(doc, opts);
    if (!plan.flags.length) throw new Error("Nothing to export — the design has no stitches");
    const realistic = t === "png_realistic";
    return planPng(plan, {
      kind: realistic ? "realistic" : "simple",
      dpi: realistic ? pics.dpiRealistic : pics.dpiSimple,
      lineWidth: pics.lineWidth,
      background: pics.background,
      fabricColor: useStore.getState().fabricColor,
      threadWeight: doc.options?.threadWeight,
    });
  }
  if (t === "yes" || t === "yes") return projectBytes(doc);
  return engine.export(doc, t, opts);
}

/** Save one target as a file. */
export async function exportTarget(t: string, opts: ExportOptions, pics: PictureSettings, name: string) {
  const s = useStore.getState();
  const file = targetFileName(t, name, false);
  try {
    const bytes = await targetBytes(s.doc, t, opts, pics);
    const ext = targetExtension(t);
    const path = await saveFile(file, bytes, [{ name: ext.toUpperCase(), extensions: [ext] }]);
    if (path) s.toast(`Exported ${file}`, "success");
  } catch (e) {
    s.toast(`Export failed: ${(e as Error).message}`, "error");
  }
}

/**
 * One machine file per top-level group in a ZIP: the hoop sections Divide for
 * hoops makes ("design_Hoop-1-top-left.pes"), or any groups the design has.
 */
export async function exportSections(format: string, opts: ExportOptions, name: string) {
  const s = useStore.getState();
  const sections = designSections(s.doc);
  if (!sections.length) return s.toast("The design has no groups to split: group its objects, or use Object ▸ Divide for hoops first", "error");
  s.toast(`Exporting ${sections.length} files…`);
  try {
    const entries = [];
    for (const section of sections) {
      const bytes = await engine.export(sectionDoc(s.doc, section), format, opts);
      entries.push({ name: `${sectionFileBase(name, section)}.${format}`, bytes });
    }
    const file = `${cleanFileName(name) || "design"}_groups.zip`;
    const path = await saveFile(file, zip(entries), [{ name: "ZIP archive", extensions: ["zip"] }]);
    if (path) s.toast(`Exported ${file} · ${entries.length} files`, "success");
  } catch (e) {
    s.toast(`Export failed: ${(e as Error).message}`, "error");
  }
}

/** ZIP export: every chosen target in one archive. */
export async function exportZip(targets: string[], opts: ExportOptions, pics: PictureSettings, name: string) {
  const s = useStore.getState();
  if (!targets.length) return s.toast("Select at least one format to export", "error");
  s.toast("Exporting ZIP…");
  try {
    const entries = [];
    for (const t of targets) entries.push({ name: targetFileName(t, name, true), bytes: await targetBytes(s.doc, t, opts, pics) });
    const path = await saveFile(`${name}.zip`, zip(entries), [{ name: "ZIP archive", extensions: ["zip"] }]);
    if (path) s.toast(`Exported ${name}.zip · ${entries.length} file${entries.length === 1 ? "" : "s"}`, "success");
  } catch (e) {
    s.toast(`Export failed: ${(e as Error).message}`, "error");
  }
}
