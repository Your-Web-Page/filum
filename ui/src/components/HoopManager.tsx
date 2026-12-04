// Design ▸ Hoop ▸ Manage hoops: your own hoops and groups. The bundled presets
// stay exactly as they are — removing one hides it on this device — and Reset
// to default brings back everything that was hidden or added.

import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { addGroup, addHoop, hoopGroupNames, hoopTaken, removeGroup, removeHoop, resetHoops } from "../lib/hoops";
import { hoopRadius } from "../lib/materials";
import { useHoopGroups, useHoopList, useHoopsChanged } from "../lib/useHoops";
import { useStore } from "../store";
import { Dialog, Num } from "./ui";

/** A hoop's name without the brand in front of it. */
const labelOf = (name: string, brand: string) => (brand && name.startsWith(`${brand} `) ? name.slice(brand.length + 1) : name);

export function HoopManagerDialog({ onClose }: { onClose: () => void }) {
  const groups = useHoopGroups();
  const hoops = useHoopList();
  const changed = useHoopsChanged();
  const [group, setGroup] = useState(() => hoopGroupNames()[0] ?? "Generic");
  const [name, setName] = useState("");
  const [width, setWidth] = useState(100);
  const [height, setHeight] = useState(100);
  const [radius, setRadius] = useState(0);
  const [newGroup, setNewGroup] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toast = useStore((s) => s.toast);

  const add = () => {
    const w = Math.round(width);
    const h = Math.round(height);
    const label = name.trim() || `${w} × ${h} mm`;
    if (label.length > 60) return setError("That name is too long — keep it under 60 characters.");
    if (hoopTaken(label)) return setError(`There is already a hoop called “${label}” — give this one another name.`);
    // the corners cannot be rounder than round ends (half the shorter side)
    const r = Math.max(0, Math.min(Math.round(radius), Math.round(Math.min(w, h) / 2)));
    addHoop({ brand: group, label, name: group ? `${group} ${label}` : label, width: w, height: h, ...(r ? { radius: r } : {}) });
    setName("");
    setError(null);
    toast(`${label} added to the Hoop picker`, "success");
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
            title="Put the bundled hoops and groups back and drop the ones you added"
            onClick={() => {
              resetHoops();
              setGroup(hoopGroupNames()[0] ?? "Generic");
              setError(null);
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
        Every hoop here is in the Hoop picker, on this computer, for every design. The bundled frames are never changed: removing one hides it here, and{" "}
        <b>Reset to default</b> brings it back.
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
                  <span className="hm-item" key={h.name}>
                    <span>{labelOf(h.name, h.brand)}</span>
                    <span className="hm-size">
                      {h.width} × {h.height} mm{hoopRadius(h) > 0.5 ? ` · corners ${Math.round(hoopRadius(h))} mm` : ""}
                    </span>
                    <button
                      className="icon-btn"
                      title={`Remove ${h.name} from the picker`}
                      aria-label={`Remove ${h.name}`}
                      onClick={() => {
                        removeHoop(h.name);
                        setError(null);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {!list.length && <span className="hint">No hoops in this group — add one below.</span>}
              </div>
            </section>
          );
        })}
      </div>
      <div className="hm-add">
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
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder={`${Math.round(width)} × ${Math.round(height)} mm`}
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
        <label className="hm-field">
          <span>Corners</span>
          <Num value={radius} unit="mm" step={1} min={0} max={Math.min(width, height) / 2} digits={0} onChange={setRadius} />
        </label>
        <button className="btn primary" onClick={add} title="Add the hoop to the picker">
          <Plus size={13} /> Add hoop
        </button>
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
          Width × height is the sewing area as the frame sits on the machine; the corner radius rounds the field it can reach (0 is square corners, half the
          shorter side is round ends).
        </p>
      )}
    </Dialog>
  );
}
