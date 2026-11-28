// The Transform panel for the selection: a 9-point reference
// point, X / Y / W / H (with a proportion lock), rotate, skew and flip.

import { FlipHorizontal2, FlipVertical2, Link2, Link2Off, RotateCcw, RotateCw } from "lucide-react";
import { useState } from "react";
import { mirrorSelection } from "../lib/arrange";
import { objectBounds, rotateAbout, scaleAbout, transformObject, translateMat, unionBoxes } from "../lib/geometry";
import { skewAbout } from "../canvas/transform";
import { useStore } from "../store";
import type { DesignObject, Vec2 } from "../types";
import { Num } from "./ui";
import { loadJson, safeSetItem } from "../lib/storage";

const REF_KEY = "filum.refPoint";
const LOCK_KEY = "filum.lockRatio";

const REF_NAMES: Record<string, string> = {
  "0,0": "Top-left",
  "0.5,0": "Top-centre",
  "1,0": "Top-right",
  "0,0.5": "Middle-left",
  "0.5,0.5": "Centre",
  "1,0.5": "Middle-right",
  "0,1": "Bottom-left",
  "0.5,1": "Bottom-centre",
  "1,1": "Bottom-right",
};

/** Apply a matrix to the selection (mirrored, skewed or stretched lettering becomes shapes). */
function applyToSelection(ids: string[], m: number[], rot = 0) {
  const det = m[0] * m[3] - m[1] * m[2];
  const similarity = Math.abs(m[0] - m[3]) < 1e-9 && Math.abs(m[1] + m[2]) < 1e-9;
  let convertedText = false;
  useStore.getState().commit((d) => ({
    ...d,
    objects: d.objects.map((o) => {
      if (!ids.includes(o.id) || o.locked) return o;
      const c = transformObject(o, m as never, rot);
      if (o.text && (det < 0 || !similarity)) {
        convertedText = true;
        return { ...c, text: undefined };
      }
      return c;
    }),
  }));
  if (convertedText) useStore.getState().toast("Lettering converted to shapes (Undo restores editable text)");
}

export function TransformPanel({ objects }: { objects: DesignObject[] }) {
  const doc = useStore((s) => s.doc);
  const [ref, setRef] = useState<[number, number]>(() => loadJson(REF_KEY, [0.5, 0.5]));
  const [lock, setLock] = useState(() => localStorage.getItem(LOCK_KEY) !== "0");
  const b = unionBoxes(objects.map(objectBounds));
  if (!b) return null;
  const ids = objects.map((o) => o.id);
  const locked = objects.some((o) => o.locked);
  const rp: Vec2 = [b.x + b.w * ref[0], b.y + b.h * ref[1]];
  // positions relative to the hoop centre (the machine's origin)
  const cx = doc.hoop.width / 2;
  const cy = doc.hoop.height / 2;
  const apply = (m: number[], rot = 0) => applyToSelection(ids, m, rot);
  const mirror = (axis: "h" | "v") => {
    const hadText = objects.some((o) => !o.locked && !!o.text);
    mirrorSelection(axis);
    if (hadText) useStore.getState().toast("Mirrored lettering converted to shapes (Undo restores editable text)");
  };
  const setW = (w: number) => {
    const k = w / (b.w || 1);
    apply(scaleAbout(k, lock ? k : 1, rp[0], rp[1]));
  };
  const setH = (h: number) => {
    const k = h / (b.h || 1);
    apply(scaleAbout(lock ? k : 1, k, rp[0], rp[1]));
  };
  const pickRef = (r: [number, number]) => {
    setRef(r);
    safeSetItem(REF_KEY, JSON.stringify(r));
  };
  return (
    <div
      title={
        locked
          ? objects.length > 1
            ? "Unlock all selected objects in Layers to edit their size or position"
            : "Unlock this object in Layers to edit its size or position"
          : undefined
      }
    >
      <div className={`transform-panel ${locked ? "disabled" : ""}`}>
        <div className="tp-top">
          <div className="refgrid" role="group" aria-label="Reference point" title="Anchor point for position, resizing, rotation and skew">
            {[0, 0.5, 1].map((y) =>
              [0, 0.5, 1].map((x) => {
                const name = REF_NAMES[`${x},${y}`] ?? "Centre";
                return (
                  <button
                    key={`${x}${y}`}
                    className={ref[0] === x && ref[1] === y ? "on" : ""}
                    onClick={() => pickRef([x, y])}
                    title={`${name} — anchor point for position, resizing, rotation and skew`}
                    aria-label={`${name} reference point`}
                  />
                );
              }),
            )}
          </div>
          <div className="tp-fields">
            <label className="tp-field" title="Horizontal position of the reference point from the hoop centre (negative = left, positive = right)">
              <span>X</span>
              <Num value={rp[0] - cx} unit="mm" onChange={(v) => apply(translateMat(v - (rp[0] - cx), 0))} />
            </label>
            <label className="tp-field" title="Vertical position of the reference point from the hoop centre (negative = above, positive = below)">
              <span>Y</span>
              <Num value={rp[1] - cy} unit="mm" onChange={(v) => apply(translateMat(0, v - (rp[1] - cy)))} />
            </label>
            <label className="tp-field" title="Total width of the selection">
              <span>W</span>
              <Num value={b.w} unit="mm" min={0.1} onChange={setW} />
            </label>
            <label className="tp-field" title="Total height of the selection">
              <span>H</span>
              <Num value={b.h} unit="mm" min={0.1} onChange={setH} />
            </label>
          </div>
          <button
            className={`icon-btn tp-lock ${lock ? "on" : ""}`}
            title={
              lock
                ? "Proportions locked — changing width or height scales both together"
                : "Proportions unlocked — width and height scale independently (turns lettering into shapes)"
            }
            aria-label={lock ? "Unlock proportions" : "Lock proportions"}
            onClick={() => {
              setLock(!lock);
              safeSetItem(LOCK_KEY, lock ? "0" : "1");
            }}
          >
            {lock ? <Link2 size={14} /> : <Link2Off size={14} />}
          </button>
        </div>
        <div className="tp-row">
          <label className="tp-field" title="Rotate around the reference point — positive turns clockwise, negative counter-clockwise">
            <span>⟲</span>
            <Num value={0} unit="°" step={15} onChange={(v) => v && apply(rotateAbout(v, rp[0], rp[1]), v)} />
          </label>
          <button
            className="icon-btn"
            title="Rotate 90° counter-clockwise around the reference point"
            aria-label="Rotate 90° counter-clockwise"
            onClick={() => apply(rotateAbout(-90, rp[0], rp[1]), -90)}
          >
            <RotateCcw size={14} />
          </button>
          <button
            className="icon-btn"
            title="Rotate 90° clockwise around the reference point"
            aria-label="Rotate 90° clockwise"
            onClick={() => apply(rotateAbout(90, rp[0], rp[1]), 90)}
          >
            <RotateCw size={14} />
          </button>
          <span className="tp-sep" />
          <button
            className="icon-btn"
            title="Flip left-to-right in place (turns lettering into shapes)"
            aria-label="Mirror horizontally"
            onClick={() => mirror("h")}
          >
            <FlipHorizontal2 size={14} />
          </button>
          <button
            className="icon-btn"
            title="Flip top-to-bottom in place (turns lettering into shapes)"
            aria-label="Mirror vertically"
            onClick={() => mirror("v")}
          >
            <FlipVertical2 size={14} />
          </button>
        </div>
        <div className="tp-row">
          <label
            className="tp-field"
            title="Slant horizontally around the reference point (within ±80°; larger angles are ignored) — positive shifts the bottom right"
          >
            <span>⧄ H</span>
            <Num value={0} unit="°" step={5} onChange={(v) => v && Math.abs(v) < 80 && apply(skewAbout(Math.tan((v * Math.PI) / 180), 0, rp[0], rp[1]))} />
          </label>
          <label
            className="tp-field"
            title="Slant vertically around the reference point (within ±80°; larger angles are ignored) — positive shifts the right side down"
          >
            <span>⧄ V</span>
            <Num value={0} unit="°" step={5} onChange={(v) => v && Math.abs(v) < 80 && apply(skewAbout(0, Math.tan((v * Math.PI) / 180), rp[0], rp[1]))} />
          </label>
        </div>
      </div>
    </div>
  );
}
