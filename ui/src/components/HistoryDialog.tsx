// Edit ▸ History: every version the undo history keeps, newest first, each
// with what that step changed. Click a step to go back to it; the steps after
// it stay available as Redo (and can be redone from here too).

import { useMemo } from "react";
import { changesBetween, describeChange } from "../lib/history";
import { useStore } from "../store";
import { Dialog } from "./ui";

interface Row {
  key: string;
  /** The version's place in the kept history (0: the oldest). */
  at: number;
  label: string;
  now?: boolean;
  undone?: boolean;
}

export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const past = useStore((s) => s.past);
  const future = useStore((s) => s.future);
  const doc = useStore((s) => s.doc);
  const rows = useMemo<Row[]>(() => {
    const versions = [...past, doc];
    const kept: Row[] = versions.map((d, i) => ({
      key: `p${i}`,
      at: i,
      label: i ? describeChange(changesBetween(versions[i - 1], d)) : "The design as it opened",
      now: i === versions.length - 1,
    }));
    // the undone versions, the next redo first
    const undone: Row[] = future.map((d, k) => ({
      key: `f${k}`,
      at: k,
      label: describeChange(changesBetween(k ? future[k - 1] : doc, d)),
      undone: true,
    }));
    return [...kept, ...undone];
  }, [past, future, doc]);
  const steps = past.length;
  return (
    <Dialog wide title="History" onClose={onClose}>
      <p className="hint" style={{ marginTop: 0 }}>
        {steps ? `${steps} change${steps === 1 ? "" : "s"} since the design opened` : "No changes yet"} · click a step to go back to it; the steps after it stay
        available as Redo.
      </p>
      <ol className="hl">
        {rows.map((r) =>
          r.undone ? (
            <li key={r.key} className="hl-undone">
              <button
                className="hl-row"
                title="Undone — click to redo up to this step"
                onClick={() => {
                  // redo walks the future stack one step at a time
                  for (let k = 0; k <= r.at; k++) useStore.getState().redo();
                }}
              >
                <span className="hl-n">↷</span>
                <span className="hl-what">{r.label}</span>
                <span className="hl-tag">Redo</span>
              </button>
            </li>
          ) : (
            <li key={r.key} className={r.now ? "hl-now" : ""}>
              <button
                className="hl-row"
                disabled={r.now}
                title={r.now ? "The design as it is now" : `Go back ${steps - r.at} step${steps - r.at === 1 ? "" : "s"}`}
                onClick={() => useStore.getState().jumpHistory(r.at)}
              >
                <span className="hl-n">{r.at + 1}</span>
                <span className="hl-what">{r.label}</span>
                {r.now && <span className="hl-tag">Now</span>}
              </button>
            </li>
          ),
        )}
      </ol>
    </Dialog>
  );
}
