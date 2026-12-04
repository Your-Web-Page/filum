// Divide a design for hoops: a design bigger than the frame is cut along a
// grid of seams, one group per hoop, with registration crosses stitched at the
// seam corners so the next hoop lines up on the last one's marks.

import { useState } from "react";
import { objectBounds, unionBoxes } from "../lib/geometry";
import { DEFAULT_HOOP_SPLIT, gridFor, splitForHoops, type HoopSplitOptions } from "../lib/hoopSplit";
import { loadMerged, safeSetItem } from "../lib/storage";
import { useStore } from "../store";
import { Dialog, Num, Row, Toggle } from "./ui";

const KEY = "filum.hoopSplit";

export function openHoopSplit() {
  useStore.getState().setDialog("hoopsplit");
}

/** The section size the grid gives, mm. */
const each = (size: number, parts: number) => Math.round((size / parts) * 10) / 10;

export function HoopSplitDialog({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const box = unionBoxes(doc.objects.filter((x) => x.visible).map(objectBounds));
  const hasDesign = !!box;
  const [o, setO] = useState<HoopSplitOptions>(() => {
    const saved = loadMerged(KEY, DEFAULT_HOOP_SPLIT);
    // a design that needs dividing starts at the grid that fits its hoop
    const fit = box ? gridFor(box, doc.hoop) : null;
    return fit && fit.cols * fit.rows > 1 ? { ...saved, ...fit } : saved;
  });
  const set = (p: Partial<HoopSplitOptions>) =>
    setO((v) => {
      const next = { ...v, ...p };
      safeSetItem(KEY, JSON.stringify(next));
      return next;
    });
  const divide = () => {
    const s = useStore.getState();
    const r = splitForHoops(s.doc, o);
    if (!r) {
      s.toast("Nothing visible to divide — draw or open a design first", "error");
      return;
    }
    s.commit(() => r.doc);
    s.select([]);
    const parts = [`${r.sections.length} hoops`];
    if (r.cut) parts.push(`${r.cut} fill${r.cut === 1 ? "" : "s"} cut`);
    if (r.marks) parts.push(`${r.marks} registration cross${r.marks === 1 ? "" : "es"}`);
    s.toast(`Divided into ${parts.join(" · ")}`, "success");
    if (r.whole) s.toast(`${r.whole} shape${r.whole === 1 ? "" : "s"} still cross a seam — cut those with the cutter (C) if they must be divided`, "info");
    onClose();
  };
  return (
    <Dialog
      live
      title="Divide for hoops"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!hasDesign}
            onClick={divide}
            title={hasDesign ? "Cut the design into these sections, one group per hoop" : "Draw or open a design first"}
          >
            Divide
          </button>
        </>
      }
    >
      <Row label="Columns" title="Sections across the design — more columns for a wide design">
        <Num value={o.cols} step={1} min={1} max={12} digits={0} onChange={(v) => set({ cols: Math.round(v) })} />
      </Row>
      <Row label="Rows" title="Sections down the design — more rows for a tall design">
        <Num value={o.rows} step={1} min={1} max={12} digits={0} onChange={(v) => set({ rows: Math.round(v) })} />
      </Row>
      <Row
        label="Registration crosses"
        title="Stitch a small cross at every seam corner in each hoop that meets there — line the next hoop up on the marks the last one sewed"
      >
        <Toggle on={o.marks} onChange={(v) => set({ marks: v })} />
      </Row>
      {o.marks && (
        <Row label="Cross size" title="Arm length of the cross — long enough to find on the fabric, short enough not to show beside the design">
          <Num value={o.markSize} step={1} min={1} max={50} unit="mm" onChange={(v) => set({ markSize: v })} />
        </Row>
      )}
      {box && (
        <p className="hint">
          {`Design ${Math.round(box.w * 10) / 10} × ${Math.round(box.h * 10) / 10} mm in a ${doc.hoop.width} × ${doc.hoop.height} mm hoop — `}
          {`${o.cols} × ${o.rows} sections of ${each(box.w, o.cols)} × ${each(box.h, o.rows)} mm.`}
        </p>
      )}
      {!box && <p className="hint warn">Draw or open a design first.</p>}
      <p className="hint">
        Each section becomes a group named for its hoop, sewn in order. Fills are cut along the seams; satins, running lines, appliqué and locked objects keep
        their shape and go whole into the hoop their middle falls in, so cut those across a seam with the cutter (C) first if they must be divided.
      </p>
    </Dialog>
  );
}
