// Sewing commands of objects (per-object stitch-out commands):
// start and end point, what follows it (Automatic / Trim / Jump / Sew, see
// lib/links) and stop after, lock stitches, minimum stitch and
// jump. For several objects — a lettering's characters, a selection — the
// settings apply to all of them, and "after" means after the last one sewn.

import { LINK_CHOICES, connectionAfter, describeConnection, linkChoiceOf } from "../lib/links";
import { useStore } from "../store";
import { setLinkChoice } from "./linkMenu";
import type { DesignObject } from "../types";
import { Num, Row, Section, Seg, Toggle } from "./ui";

/** A value of the object's own, or the design default (shown dimmed) until set. */
export function OwnValue({
  label,
  title,
  value,
  fallback,
  onChange,
}: {
  label: string;
  title: string;
  value: number | undefined;
  fallback: number;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <Row label={label} title={title}>
      <span className="dz-inline">
        <span
          style={{ opacity: value == null ? 0.55 : 1 }}
          title={
            value == null
              ? "Using the design default from Design ▸ Stitch-out — enter a value to override"
              : "Custom value for this object — click Default to inherit from Design ▸ Stitch-out"
          }
        >
          <Num value={value ?? fallback} step={0.1} min={0} max={20} unit="mm" onChange={(v) => onChange(v)} />
        </span>
        {value != null && (
          <button className="btn sm ghost" title="Clear this override and use the design default from Design ▸ Stitch-out" onClick={() => onChange(undefined)}>
            Default
          </button>
        )}
      </span>
    </Row>
  );
}

const LOCKS = [
  ["both", "Both", "Sew anchor lock stitches at both the start (tie-in) and end (tie-out)"],
  ["start", "Start", "Sew anchor lock stitches only at the start (tie-in)"],
  ["end", "End", "Sew anchor lock stitches only at the end (tie-out)"],
  ["none", "None", "No lock stitches — only recommended when other stitches cover both ends"],
] as const;

export function CommandsSection({ objects }: { objects: DesignObject[] }) {
  const machine = useStore((s) => s.doc.machine);
  const order = useStore((s) => s.doc.objects);
  const plan = useStore((s) => s.plan);
  if (!objects.length) return null;
  const one = objects.length === 1 ? objects[0] : null;
  // "after": the last of them in the stitch order
  const last = [...objects].sort((a, b) => order.indexOf(a) - order.indexOf(b)).at(-1)!;
  const ids = new Set(objects.map((o) => o.id));
  const choice = linkChoiceOf(last);
  const conn = connectionAfter(plan, { objects: order }, last.id);
  const all = (p: Partial<DesignObject>) => useStore.getState().updateObject([...ids], p);
  const ties = objects.every((o) => (o.ties ?? "both") === (objects[0].ties ?? "both")) ? (objects[0].ties ?? "both") : null;
  const same = <T,>(f: (o: DesignObject) => T) => (objects.every((o) => f(o) === f(objects[0])) ? f(objects[0]) : undefined);
  return (
    <Section title="Commands" defaultOpen={!!(one?.start || one?.end || choice !== "auto" || last.stopAfter)}>
      {one &&
        (["start", "end"] as const).map((k) => (
          <Row
            key={k}
            label={k === "start" ? "Start point" : "End point"}
            title="Drag the S (start) or E (end) pin on the canvas to control where stitching enters or leaves; double-click a pin to return to automatic"
          >
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="stat">
                {one[k] ? `${one[k]![0].toFixed(1)}, ${one[k]![1].toFixed(1)} mm` : k === "start" ? "Nearest the last object" : "Automatic"}
              </span>
              {one[k] && (
                <button
                  className="btn sm ghost"
                  title={k === "start" ? "Reset to automatic start point (nearest the previous object)" : "Reset to automatic end point"}
                  onClick={() => useStore.getState().updateObject(one.id, { [k]: undefined })}
                >
                  Reset
                </button>
              )}
            </span>
          </Row>
        ))}
      <Row
        label="After it"
        title={`What the needle does between ${one ? "this object" : "the last selected object"} and the next one — you can also click the line between two objects on the canvas (View ▸ Jump stitches)`}
      >
        <div className="seg">
          {LINK_CHOICES.map((c) => (
            <button key={c.id} className={choice === c.id ? "on" : ""} title={c.hint} onClick={() => setLinkChoice([last.id], c.id)}>
              {c.label === "Automatic" ? "Auto" : c.label}
            </button>
          ))}
        </div>
      </Row>
      {conn && (
        <p className={`cmd-now ${conn.visible && choice !== "auto" ? "warn" : ""}`}>
          {choice === "auto" ? "Automatic: " : "Now: "}
          {describeConnection(conn)}
        </p>
      )}
      <Row
        label="Stop after"
        title={`Pause the machine after sewing ${one ? "this object" : "the last selected object"} — useful for placing appliqué fabric, puff foam or checking alignment`}
      >
        <Toggle on={last.stopAfter} onChange={(v) => useStore.getState().updateObject(last.id, { stopAfter: v })} />
      </Row>
      <Row label="Locks" title="Tiny anchor stitches (tie-in and tie-out) so the thread won't unravel — choose their shape in Design ▸ Stitch-out">
        <Seg value={ties} options={LOCKS} onChange={(v) => all({ ties: v === "both" ? undefined : v })} />
      </Row>
      <Row
        label="Force lock"
        title="Always sew anchor locks at the end of this object and the start of the next, even without a trim between them — prevents unravelling if you hand-snip jump threads later"
      >
        <Toggle on={objects.every((o) => !!o.forceLock)} onChange={(v) => all({ forceLock: v || undefined })} />
      </Row>
      <OwnValue
        label="Min. stitch"
        title="Drop stitches shorter than this — prevents thread nests, stiff bumps and needle breaks. Default comes from Design ▸ Stitch-out"
        value={same((o) => o.minStitch)}
        fallback={machine.minStitch}
        onChange={(v) => all({ minStitch: v })}
      />
      {choice === "auto" && (
        <OwnValue
          label="Min. jump"
          title="Sew straight across gaps up to this length without locking or trimming — saves time on small jumps. Default matches the trim distance in Design ▸ Stitch-out"
          value={same((o) => o.minJump)}
          fallback={machine.trimDistance}
          onChange={(v) => all({ minJump: v })}
        />
      )}
    </Section>
  );
}
