// File ▸ Export each group: one stitch file per top-level group in a ZIP.
// The groups Divide for hoops makes ("Hoop 1 · top left") become one file per
// hoop, each holding that section's objects and thread colours; any other
// grouping of the design works the same way.

import { useEffect, useMemo, useState } from "react";
import { FileArchive } from "lucide-react";
import { engine } from "../engine/client";
import { exportSections, isMachineFormat } from "../lib/exportFiles";
import { designSections, sectionFileBase } from "../lib/sections";
import { uniqueNames } from "../lib/zip";
import { safeSetItem } from "../lib/storage";
import { useStore } from "../store";
import type { FormatInfo } from "../types";
import { Dialog } from "./ui";

export function GroupExportDialog({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const sections = useMemo(() => designSections(doc), [doc]);
  const [formats, setFormats] = useState<FormatInfo[]>([]);
  useEffect(() => {
    engine.formats().then(setFormats);
  }, []);
  const machine = formats.filter((f) => f.canWrite && isMachineFormat(f.extension));
  const [fmt, setFmt] = useState(() => localStorage.getItem("filum.format") ?? "pes");
  useEffect(() => {
    if (machine.length && !machine.some((f) => f.extension === fmt)) setFmt(machine[0].extension);
  }, [machine, fmt]);
  const pesVersion = localStorage.getItem("filum.pesVersion") === "6" ? 6 : 1;
  const name = doc.name || "design";
  // the ZIP's own naming, so the list shows exactly the files it writes
  const files = useMemo(() => uniqueNames(sections.map((s) => sectionFileBase(name, s))).map((base) => `${base}.${fmt}`), [sections, name, fmt]);
  const none = !sections.length;
  const doExport = () => {
    safeSetItem("filum.format", fmt);
    onClose();
    void exportSections(fmt, { pesVersion }, name);
  };
  return (
    <Dialog
      wide
      title="Export each group"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={none || !machine.length} onClick={doExport} title={none ? "The design has no groups to split" : undefined}>
            <FileArchive size={14} /> Export {none ? "" : `${sections.length} file${sections.length === 1 ? "" : "s"}`}
          </button>
        </>
      }
    >
      {none ? (
        <div>
          <p>
            This design has no groups to split. <b>Object ▸ Divide for hoops…</b> cuts a design that is bigger than the frame into hoop-sized sections and
            groups each one; grouping objects by hand (<b>Object ▸ Group</b>) works too.
          </p>
          <p className="hint">Each group then becomes a stitch file of its own in the ZIP, named after the group.</p>
          <button
            className="btn"
            onClick={() => {
              onClose();
              useStore.getState().setDialog("hoopsplit");
            }}
          >
            Divide for hoops…
          </button>
        </div>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            <b>
              {sections.length} file{sections.length === 1 ? "" : "s"}
            </b>{" "}
            — one per group, each with that group's objects and thread colours; objects no group holds go in an <b>Ungrouped</b> file. A shop sewing a big
            design hoop by hoop gets the file for each hooping.
          </p>
          <div className="row" style={{ marginBottom: 10 }}>
            <label className="grow" htmlFor="ge-format">
              Format
            </label>
            <select id="ge-format" className="select" value={fmt} onChange={(e) => setFmt(e.target.value)}>
              {machine.map((f) => (
                <option key={f.extension} value={f.extension}>
                  .{f.extension.toUpperCase()} — {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="hint" style={{ marginBottom: 4 }}>
            Saved as <b>{name}_groups.zip</b>:
          </div>
          <ol className="ge-files">
            {files.map((f, i) => (
              <li key={i}>
                <span className="ge-name">{f}</span>
                <span className="hint">
                  {sections[i].ids.length} object{sections[i].ids.length === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>
  );
}
