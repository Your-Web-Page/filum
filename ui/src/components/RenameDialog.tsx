// Edit ▸ Rename selected…: names several objects (or groups) in one step,
// numbered from the first — for hoop sections, badges and batch lettering.

import { useMemo, useState } from "react";
import { groupsOf, selectedUnits } from "../lib/groups";
import { renamePlan, renamePreview, startingBase, type RenameUnit } from "../lib/rename";
import { useStore } from "../store";
import { Dialog, Row, Toggle } from "./ui";

export function RenameDialog({ onClose }: { onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const units = useMemo<RenameUnit[]>(() => {
    const { groups, objects } = selectedUnits(doc, new Set(selection));
    // the number follows the sewing order: a group stands where its first object does
    const at = new Map<string, number>();
    doc.objects.forEach((o, i) => {
      at.set(o.id, i);
      for (const g of groupsOf(doc, o)) if (!at.has(g)) at.set(g, i);
    });
    const all: RenameUnit[] = [
      ...objects.map((o) => ({ kind: "object" as const, id: o.id, name: o.name })),
      ...groups.map((g) => ({ kind: "group" as const, id: g, name: doc.groupNames?.[g] ?? "Group" })),
    ];
    return all.sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
  }, [doc, selection]);
  const [base, setBase] = useState(() => startingBase(units));
  const [number, setNumber] = useState(units.length > 1);
  const [start, setStart] = useState(1);
  const plan = renamePlan(units, { base, start, number });
  const preview = renamePreview(plan, 5);
  const apply = () => {
    const byObject = new Map(plan.filter((u) => u.kind === "object").map((u) => [u.id, u.name]));
    useStore.getState().commit((d) => {
      const objects = d.objects.map((o) => (byObject.has(o.id) ? { ...o, name: byObject.get(o.id)! } : o));
      const names = { ...(d.groupNames ?? {}) };
      for (const u of plan) if (u.kind === "group") names[u.id] = u.name;
      return { ...d, objects, groupNames: Object.keys(names).length ? names : undefined };
    });
    useStore.getState().toast(`Renamed ${units.length} ${units.length === 1 ? "item" : "items"}`, "success");
    onClose();
  };
  return (
    <Dialog
      title="Rename selected"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={apply}
            disabled={!units.length || !base.trim()}
            title={units.length ? undefined : "Select objects or groups first"}
          >
            Rename {units.length ? `${units.length} ${units.length === 1 ? "item" : "items"}` : ""}
          </button>
        </>
      }
    >
      {units.length ? (
        <>
          <Row label="Name">
            <input className="input" value={base} autoFocus onChange={(e) => setBase(e.target.value)} aria-label="New name" />
          </Row>
          <Row label="Number them" title="Badge 1, Badge 2 … in the order the items sew; off, every item gets the same name">
            <Toggle on={number} onChange={setNumber} />
            {number && units.length > 1 && (
              <input
                className="input"
                type="number"
                min={0}
                step={1}
                value={start}
                onChange={(e) => setStart(Number(e.target.value))}
                style={{ width: 64 }}
                aria-label="First number"
                title="The number the first item gets"
              />
            )}
          </Row>
          <div className="hint" style={{ margin: "8px 0 4px" }}>
            {units.length} {units.length === 1 ? "item" : "items"}, in sewing order:
          </div>
          <ol className="rename-list">
            {preview.names.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
            {preview.more > 0 && <li className="hint">…and {preview.more} more</li>}
          </ol>
          <p className="hint">Groups are renamed in the Layers list; objects keep their stitches and position.</p>
        </>
      ) : (
        <p className="hint">Select one or more objects or groups first.</p>
      )}
    </Dialog>
  );
}
