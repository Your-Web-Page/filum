// The Shape tool's picker: every shape it draws, as a picture, in a dialog so
// the choice is one click instead of a dropdown of names.

import { ShapeGlyph } from "../icons/shapes";
import { SHAPE_KINDS, type ShapeKind } from "../lib/shapeOps";
import { Dialog } from "./ui";

export function ShapePickerDialog({ value, onPick, onClose }: { value: ShapeKind; onPick: (kind: ShapeKind) => void; onClose: () => void }) {
  return (
    <Dialog title="Shape" onClose={onClose}>
      <div className="style-grid shp-grid">
        {SHAPE_KINDS.map((s) => (
          <button
            key={s.kind}
            className={`style-card${s.kind === value ? " on" : ""}`}
            title={`Draw ${s.name.toLowerCase()}s`}
            aria-pressed={s.kind === value}
            onClick={() => {
              onPick(s.kind);
              onClose();
            }}
          >
            <ShapeGlyph kind={s.kind} />
            {s.name}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
