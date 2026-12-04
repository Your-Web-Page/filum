// Design ▸ Hoop ▸ Manage hoops: your own hoops and groups. The bundled presets
// are never changed in place — removing one hides it on this device, and a
// change to one keeps your version in the picker — and Reset to default brings
// back everything that was hidden, changed or added.

import { Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { addGroup, addHoop, hoopGroupNames, hoopTaken, removeGroup, removeHoop, resetHoops, updateHoop, type HoopPreset } from "../lib/hoops";
import { fieldShape, fieldShapeLabel, fieldShapeRadius, type FieldShape } from "../lib/materials";
import { useHoopGroups, useHoopList, useHoopsChanged } from "../lib/useHoops";
import { useStore } from "../store";
import { Dialog, Num } from "./ui";

/** A hoop's name without the brand in front of it. */
const labelOf = (name: string, brand: string) => (brand && name.startsWith(`${brand} `) ? name.slice(brand.length + 1) : name);

/** The name a hoop gets when you don't give it one. */
const autoLabel = (w: number, h: number) => `${w} × ${h} mm`;

/** The three shapes a hoop is made in, as buttons. */
const SHAPES: [FieldShape, string, string][] = [
  ["square", "Square", "Square corners — the stitches reach the full width × height"],
  ["rounded", "Rounded square", "Rounded square — the corners of the field curve in"],
  ["oval", "Oval", "Oval — the stitches stay inside an ellipse (a circle when the sides are equal)"],
];

/** A small drawing of the field a shape gives: a square, a rounded square or an oval. */
function ShapeGlyph({ shape }: { shape: FieldShape }) {
  if (shape === "oval")
    return (
      <svg width="13" height="9" viewBox="0 0 13 9" aria-hidden="true">
        <ellipse cx="6.5" cy="4.5" rx="5.5" ry="3.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  return (
    <svg width="13" height="9" viewBox="0 0 13 9" aria-hidden="true">
      <rect x="1" y="1" width="11" height="7" rx={shape === "rounded" ? 2.5 : 0} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function HoopManagerDialog({ onClose }: { onClose: () => void }) {
  const groups = useHoopGroups();
  const hoops = useHoopList();
  const changed = useHoopsChanged();
  const [group, setGroup] = useState(() => hoopGroupNames()[0] ?? "Generic");
  const [name, setName] = useState("");
  const [width, setWidth] = useState(100);
  const [height, setHeight] = useState(100);
  const [shape, setShape] = useState<FieldShape>("rounded");
  const [editing, setEditing] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toast = useStore((s) => s.toast);

  /** Put the form back to adding a new hoop. */
  const clear = () => {
    setEditing(null);
    setName("");
    setShape("rounded");
    setError(null);
  };

  const save = () => {
    const w = Math.round(width);
    const h = Math.round(height);
    const label = name.trim() || autoLabel(w, h);
    if (label.length > 60) return setError("That name is too long — keep it under 60 characters.");
    const full = group ? `${group} ${label}` : label;
    if (hoopTaken(full) && full !== editing) return setError(`There is already a hoop called “${label}” — give this one another name.`);
    const radius = fieldShapeRadius(shape, w, h);
    const hoop: HoopPreset = { brand: group, label, name: full, width: w, height: h, ...(radius ? { radius } : {}) };
    if (editing) {
      updateHoop(editing, hoop);
      toast(`${label} changed`, "success");
    } else {
      addHoop(hoop);
      toast(`${label} added to the Hoop picker`, "success");
    }
    clear();
  };

  /** Load a hoop into the form (the name is left empty when it only repeats the size). */
  const edit = (h: HoopPreset) => {
    const label = labelOf(h.name, h.brand);
    setEditing(h.name);
    setGroup(h.brand);
    setName(label === autoLabel(Math.round(h.width), Math.round(h.height)) ? "" : label);
    setWidth(h.width);
    setHeight(h.height);
    setShape(fieldShape(h));
    setError(null);
  };

  const addG = () => {
    const g = newGroup.trim();
    if (!g) return;
    if (g.length > 40) return setError("That group name is too long — keep it under 40 characters.");
    if (groups.some((x) => x.toLowerCase() === g.toLowerCase())) return setError(`“${g}” is already a group.`);
    addGroup(g);
    setGroup(g);
    setNewGroup("");
    setError(null);
  };

  return (
    <Dialog
      wide
      title="Hoops"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn"
            title="Put the bundled hoops and groups back and drop the ones you added or changed"
            onClick={() => {
              resetHoops();
              setGroup(hoopGroupNames()[0] ?? "Generic");
              clear();
              toast("The bundled hoops are back", "success");
            }}
            disabled={!changed}
          >
            <RotateCcw size={13} /> Reset to default
          </button>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <p className="hint" style={{ padding: "0 2px 6px" }}>
        Every hoop here is in the Hoop picker, on this computer, for every design. Click a hoop to change its size, its shape or its name. The bundled frames
        are never changed: removing one hides it here, changing one keeps your version in its place, and <b>Reset to default</b> brings them back.
      </p>
      <div className="hm-groups">
        {groups.map((g) => {
          const list = hoops.filter((h) => h.brand === g);
          return (
            <section key={g} className="hm-group">
              <header>
                <b>{g}</b>
                <span className="stat">
                  {list.length} hoop{list.length === 1 ? "" : "s"}
                </span>
                <div className="spacer" />
                <button
                  className="icon-btn"
                  title={`Remove the ${g} group and every hoop in it from the picker`}
                  aria-label={`Remove the ${g} group`}
                  onClick={() => {
                    if (editing && hoops.some((h) => h.name === editing && h.brand === g)) clear();
                    removeGroup(g);
                    if (g === group) setGroup(hoopGroupNames()[0] ?? "Generic");
                    setError(null);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </header>
              <div className="hm-items">
                {list.map((h) => (
                  <div className={`hm-item ${editing === h.name ? "editing" : ""}`} key={h.name}>
                    <button
                      className="hm-edit"
                      onClick={() => edit(h)}
                      title={`Change ${h.name} — its size, its shape or its name`}
                      aria-label={`Edit ${h.name}`}
                    >
                      <Pencil size={12} />
                      <span>{labelOf(h.name, h.brand)}</span>
                      <span className="hm-size">
                        {h.width} × {h.height} mm · {fieldShapeLabel(h)}
                      </span>
                    </button>
                    <button
                      className="icon-btn"
                      title={`Remove ${h.name} from the picker`}
                      aria-label={`Remove ${h.name}`}
                      onClick={() => {
                        if (editing === h.name) clear();
                        removeHoop(h.name);
                        setError(null);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {!list.length && <span className="hint">No hoops in this group — add one below.</span>}
              </div>
            </section>
          );
        })}
      </div>
      <div className="hm-form">
        <h4>{editing ? `Edit ${editing}` : "Add a hoop"}</h4>
        <div className="hm-fields">
          <label className="hm-field">
            <span>Group</span>
            <select className="select" value={group} onChange={(e) => setGroup(e.target.value)}>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label className="hm-field grow">
            <span>Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              placeholder={autoLabel(Math.round(width), Math.round(height))}
              spellCheck={false}
              aria-label="Hoop name"
            />
          </label>
          <label className="hm-field">
            <span>Width</span>
            <Num value={width} unit="mm" step={5} min={20} max={2000} digits={0} onChange={setWidth} />
          </label>
          <label className="hm-field">
            <span>Height</span>
            <Num value={height} unit="mm" step={5} min={20} max={2000} digits={0} onChange={setHeight} />
          </label>
        </div>
        <div className="hm-field">
          <span>Shape of the sewing field</span>
          <div className="seg hm-shape">
            {SHAPES.map(([id, label, title]) => (
              <button key={id} className={shape === id ? "on" : ""} onClick={() => setShape(id)} title={title} aria-pressed={shape === id}>
                <ShapeGlyph shape={id} /> {label}
              </button>
            ))}
          </div>
        </div>
        <div className="hm-actions">
          <button className="btn primary" onClick={save} title={editing ? `Save the changes to ${editing}` : "Add the hoop to the picker"}>
            {editing ? <Pencil size={13} /> : <Plus size={13} />} {editing ? "Save changes" : "Add hoop"}
          </button>
          {editing && (
            <button className="btn ghost" onClick={clear} title="Leave the hoop as it was">
              Cancel
            </button>
          )}
        </div>
      </div>
      <div className="hm-add">
        <label className="hm-field grow">
          <span>New group</span>
          <input
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addG()}
            placeholder="My frames"
            spellCheck={false}
            aria-label="New group name"
          />
        </label>
        <button className="btn" onClick={addG} disabled={!newGroup.trim()} title="Add a group of your own to file hoops under">
          <Plus size={13} /> Add group
        </button>
      </div>
      {error ? (
        <p className="hint warn">{error}</p>
      ) : (
        <p className="hint">
          Width × height is the sewing area as the frame sits on the machine. A square field reaches the full width × height, a rounded square curves its
          corners in, and an oval keeps the stitches inside an ellipse.
        </p>
      )}
    </Dialog>
  );
}
