// Multicolour satin: split the selected satin into colour stripes across its
// width from its Properties section.

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { splitSatin, type Stripe } from "../lib/multicolorSatin";
import { useStore } from "../store";
import type { DesignObject } from "../types";
import { ThreadPicker } from "./ThreadPicker";
import { Num, Row, Btn } from "./ui";

export function MulticolorSatin({ o }: { o: DesignObject }) {
  const threads = useStore((s) => s.doc.threads);
  const other = threads.find((t) => t.id !== o.thread)?.id ?? o.thread;
  const [stripes, setStripes] = useState<Stripe[]>([
    { thread: o.thread, width: 1 },
    { thread: other, width: 1 },
  ]);
  const [overlap, setOverlap] = useState(0.2);
  const set = (i: number, p: Partial<Stripe>) => setStripes(stripes.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const split = () => {
    const parts = splitSatin(o, stripes, overlap);
    if (!parts) {
      useStore.getState().toast("Could not split this satin column — check that it has valid rails and at least two stripes", "error");
      return;
    }
    const s = useStore.getState();
    s.commit((d) => {
      const i = d.objects.findIndex((x) => x.id === o.id);
      const objects = [...d.objects];
      objects.splice(i, 1, ...parts);
      return { ...d, objects };
    });
    s.select(parts.map((p) => p.id));
    s.toast(`Split into ${parts.length} stripes (Undo restores the single column)`, "success");
  };
  return (
    <div className="mc-satin">
      <p className="hint" style={{ margin: "0 0 6px" }}>
        Widths are proportions across the column (e.g. 1× and 2× gives a 1:2 split). Replaces this column — Undo restores the single column.
      </p>
      {stripes.map((st, i) => (
        <div key={i} className="mc-stripe">
          <span className="stat">{i + 1}</span>
          <ThreadPicker value={st.thread} onPick={(t) => set(i, { thread: t })} />
          <span title="Relative width of this stripe compared with the others (e.g. 2× is twice as wide as 1×)">
            <Num value={st.width} step={0.5} min={0.1} max={10} digits={1} unit="×" onChange={(v) => set(i, { width: v })} />
          </span>
          {stripes.length > 2 && (
            <Btn
              variant="subtle"
              size="small"
              title="Remove this stripe"
              aria-label="Remove stripe"
              onClick={() => setStripes(stripes.filter((_, k) => k !== i))}
            >
              <Trash2 size={12} />
            </Btn>
          )}
        </div>
      ))}
      <div className="mc-actions">
        <Btn
          variant="subtle"
          size="small"
          title="Add another colour stripe across the satin column"
          onClick={() => setStripes([...stripes, { thread: threads[(stripes.length + 1) % Math.max(1, threads.length)]?.id ?? o.thread, width: 1 }])}
        >
          <Plus size={12} /> Stripe
        </Btn>
        <Row label="Overlap" title="How far each stripe tucks under its neighbour so no gap opens between colours on fabric">
          <Num value={overlap} step={0.1} min={0} max={1.5} unit="mm" onChange={setOverlap} />
        </Row>
        <Btn
          variant="primary"
          size="small"
          onClick={split}
          title="Replace this column with one satin column per stripe (the first keeps the underlay; Undo restores the single column)"
        >
          Split into stripes
        </Btn>
      </div>
    </div>
  );
}
