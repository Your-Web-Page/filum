// Floating bar while a reference picture is adjusted on the canvas: opacity,
// behind / over the stitches, grey, mirror, size, fit, lock, digitize, delete.

import { Check, FlipHorizontal2, Lock, Maximize, RotateCcw, Trash2 } from "lucide-react";
import { Digitize } from "../icons/stitch";
import { pending } from "../lib/actions";
import { fitReferenceToHoop, referenceBytes, removeReference, updateReference } from "../lib/references";
import { useStore } from "../store";
import { Grip, Num, Seg, useMovable } from "./ui";

export function ReferenceBar({ id }: { id: string }) {
  const r = useStore((s) => s.doc.references?.find((x) => x.id === id));
  const mv = useMovable("refbar");
  if (!r) return null;
  const set = (patch: Parameters<typeof updateReference>[1]) => updateReference(id, patch);
  const done = () => useStore.getState().set({ refEdit: null });
  // live while dragging the slider, one undo step at the end
  const opacityLive = (v: number) => updateReference(id, { opacity: v / 100 }, true);
  const aspect = r.width / r.height;
  return (
    <div
      className="ref-bar"
      onPointerDown={(e) => e.stopPropagation()}
      style={{ transform: mv.moved ? `translate(${mv.off[0]}px, ${mv.off[1]}px)` : undefined }}
      data-movable
    >
      <Grip grip={mv.grip} vertical />
      <span className="ref-name" title={r.name}>
        {r.name}
      </span>
      <label className="ref-field" title="Reference opacity — lower it so your stitches stand out clearly while tracing">
        <input
          type="range"
          min={5}
          max={100}
          step={1}
          aria-label="Reference opacity"
          value={Math.round(r.opacity * 100)}
          // one undo step per drag or key press; a click that changes nothing leaves none
          onPointerDown={() => useStore.getState().checkpoint()}
          onPointerUp={() => useStore.getState().dropCheckpoint()}
          onKeyDown={(e) => {
            if (!e.repeat && /^(Arrow|Page|Home|End)/.test(e.key)) useStore.getState().checkpoint();
          }}
          onKeyUp={() => useStore.getState().dropCheckpoint()}
          onChange={(e) => opacityLive(+e.target.value)}
        />
        <span className="stat">{Math.round(r.opacity * 100)}%</span>
      </label>
      <Seg
        label="Placement"
        value={r.placement}
        options={
          [
            ["behind", "Behind", "Place the picture behind your stitches"],
            ["over", "Over", "Overlay the picture on top of stitches like tracing paper"],
          ] as const
        }
        onChange={(v) => set({ placement: v })}
      />
      <button
        className={`icon-btn ${r.grayscale ? "on" : ""}`}
        aria-label="Greyscale"
        aria-pressed={!!r.grayscale}
        onClick={() => set({ grayscale: !r.grayscale })}
        title="Show in greyscale — helps coloured threads stand out while tracing"
      >
        <span className="ref-grey" />
      </button>
      <button
        className={`icon-btn ${r.flip ? "on" : ""}`}
        aria-label="Mirror horizontally"
        aria-pressed={!!r.flip}
        onClick={() => set({ flip: !r.flip })}
        title="Mirror the reference picture horizontally"
      >
        <FlipHorizontal2 size={15} />
      </button>
      <div className="vsep" />
      <label className="ref-field" title="Reference width — height scales in proportion">
        W
        <Num
          value={r.width}
          unit="mm"
          step={1}
          min={1}
          digits={1}
          onChange={(w) => set({ width: w, height: w / aspect, x: r.x + (r.width - w) / 2, y: r.y + (r.height - w / aspect) / 2 })}
        />
      </label>
      <label className="ref-field" title="Reference height — width scales in proportion">
        H
        <Num
          value={r.height}
          unit="mm"
          step={1}
          min={1}
          digits={1}
          onChange={(h) => set({ height: h, width: h * aspect, x: r.x + (r.width - h * aspect) / 2, y: r.y + (r.height - h) / 2 })}
        />
      </label>
      <button className="icon-btn" aria-label="Fit to hoop" onClick={() => fitReferenceToHoop(id)} title="Scale and centre the picture inside the hoop">
        <Maximize size={15} />
      </button>
      <button
        className="icon-btn"
        aria-label="Straighten"
        onClick={() => set({ rotation: 0 })}
        disabled={!r.rotation}
        title={r.rotation ? `Reset rotation from ${r.rotation}° back to 0°` : "Picture is already straight (0°)"}
      >
        <RotateCcw size={15} />
      </button>
      <div className="vsep" />
      <button
        className="icon-btn"
        aria-label="Auto-digitize"
        title="Auto-digitize this picture into embroidery stitches"
        onClick={async () => {
          pending.image = await referenceBytes(r);
          useStore.getState().set({ refEdit: null });
          useStore.getState().setDialog("digitize");
        }}
      >
        <Digitize size={15} />
      </button>
      <button
        className="icon-btn"
        aria-label="Lock picture"
        title="Lock the picture in place so you can't move it by accident (unlock in Layers ▸ References)"
        onClick={() => {
          set({ locked: true });
          done();
        }}
      >
        <Lock size={15} />
      </button>
      <button className="icon-btn" aria-label="Remove picture" title="Remove this reference picture from the design (Del)" onClick={() => removeReference(id)}>
        <Trash2 size={15} />
      </button>
      <button className="btn sm primary" onClick={done} title="Finish adjusting the reference picture (Enter)">
        <Check size={14} /> Done
      </button>
    </div>
  );
}
