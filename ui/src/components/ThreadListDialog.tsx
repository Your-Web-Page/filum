// Apply a thread list: the colour blocks of the design next to the threads of
// a TXT / COL / EDR / INF file, block by block — e.g. to bring back the
// colours of a DST, which stores none.

import { ArrowRight, FileText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { engine } from "../engine/client";
import { openFile } from "../lib/platform";
import { chartLabel, loadChart, useCharts } from "../lib/threads";
import { matchCatalog, needsChart, pendingThreadList, THREAD_LIST_EXT } from "../lib/threadList";
import { syncTextThreads } from "../lib/textSettle";
import { useStore } from "../store";
import type { ThreadListEntry } from "../types";
import { lastChart } from "./ThreadPicker";
import { Dialog } from "./ui";
import "../output.css";

/** Pick a thread list file and open the dialog with it. */
export async function chooseThreadList() {
  const f = await openFile([{ name: "Thread lists (TXT, COL, EDR, INF)", extensions: THREAD_LIST_EXT }]);
  if (!f) return;
  pendingThreadList.name = f.name;
  pendingThreadList.bytes = f.bytes;
  useStore.getState().setDialog("threadlist");
}

const KIND: Record<string, string> = {
  txt: "Text thread list",
  col: "COL thread colours",
  edr: "EDR thread colours",
  inf: "INF threads (Viking, Pfaff)",
};

export function ThreadListDialog({ onClose }: { onClose: () => void }) {
  const plan = useStore((s) => s.plan);
  const [file, setFile] = useState(() => ({ ...pendingThreadList }));
  const [list, setList] = useState<{ kind: string; entries: ThreadListEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const charts = useCharts();
  const [chart, setChart] = useState(lastChart);
  const [matched, setMatched] = useState<ThreadListEntry[] | null>(null);

  useEffect(() => {
    if (!file.bytes.length) return;
    setError(null);
    setList(null);
    engine
      .readThreadList(file.bytes, file.name)
      .then(setList)
      .catch((e) => setError((e as Error).message));
  }, [file]);
  // lines without colours, matched by catalogue number
  const chartNeeded = !!list && needsChart(list.entries);
  useEffect(() => {
    if (!list) return setMatched(null);
    if (!chartNeeded) return setMatched(list.entries);
    let live = true;
    loadChart(chart)
      .then((c) => live && setMatched(matchCatalog(list.entries, c)))
      .catch(() => live && setMatched(list.entries));
    return () => {
      live = false;
    };
  }, [list, chart, chartNeeded]);

  const blocks = useMemo(() => plan?.threads ?? [], [plan]);
  const entries = useMemo(() => matched ?? [], [matched]);
  const rows = Math.max(blocks.length, entries.length);
  const applied = useMemo(() => blocks.filter((_, i) => entries[i]?.color).length, [blocks, entries]);
  const unchanged = blocks.filter((b, i) => entries[i]?.color && entries[i].color!.toLowerCase() === b.color.toLowerCase()).length;

  const apply = async () => {
    const s = useStore.getState();
    try {
      const r = await engine.applyThreadList(s.doc, entries);
      let shapes = 0;
      s.commit((d) => {
        const touched = new Set<string>();
        const objects = d.objects.map((o, i) => {
          const thread = r.document.objects[i]?.thread ?? o.thread;
          if (thread === o.thread) return o;
          if (o.text) touched.add(o.text.group);
          return { ...o, thread };
        });
        // letterings keep their new colours when laid out again (a thread the
        // engine split into two can't be one lettering colour: those become shapes)
        const synced = syncTextThreads(objects, touched);
        shapes = synced.shapes;
        return { ...d, threads: r.document.threads, objects: synced.objects, threadSources: r.document.threadSources };
      });
      s.toast(
        `Applied ${r.report.applied} of ${r.report.blocks} colour block${r.report.blocks === 1 ? "" : "s"} from ${file.name}` +
          (shapes ? ` · ${shapes} lettering${shapes === 1 ? " was" : "s were"} turned into shapes, as one font colour got several threads` : ""),
        "success",
      );
      onClose();
    } catch (e) {
      s.toast(`Could not apply the thread list: ${(e as Error).message}`, "error");
    }
  };
  const pick = async () => {
    const f = await openFile([{ name: "Thread lists (TXT, COL, EDR, INF)", extensions: THREAD_LIST_EXT }]);
    if (f) setFile({ name: f.name, bytes: f.bytes });
  };
  const sw = (c: string | null | undefined) => <i className={c ? "" : "none"} style={c ? { background: c } : undefined} />;
  const label = (e: { name: string; code: string; brand: string }) => [e.brand, e.code].filter(Boolean).join(" ") + (e.name ? ` ${e.name}` : "");
  const applyTitle = !blocks.length
    ? "This design has no stitched colour blocks to recolour yet"
    : !file.bytes.length
      ? "Choose a thread list file first"
      : !applied
        ? "No matching colours found in this list — try selecting a different thread chart above"
        : `Apply ${applied} colour${applied === 1 ? "" : "s"} from ${file.name} to the design's colour blocks`;

  return (
    <Dialog
      live
      wide
      title="Apply thread list"
      onClose={onClose}
      footer={
        <>
          <button className="btn" title="Open a TXT, COL, EDR or INF thread list file" onClick={pick}>
            <FileText size={14} /> {file.bytes.length ? "Other file…" : "Choose file…"}
          </button>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!applied || !blocks.length} title={applyTitle} onClick={apply}>
            Apply {applied ? `${applied} colour${applied === 1 ? "" : "s"}` : ""}
          </button>
        </>
      }
    >
      <p className="hint" style={{ marginTop: 0 }}>
        Assigns colours in sew order: colour block 1 takes the first thread in the list, block 2 takes the second, and so on. Useful for restoring colours to
        DST or EXP files (which store none) from an accompanying COL, EDR, INF or TXT thread list.
      </p>
      {!file.bytes.length && <p className="hint">Choose a TXT, COL, EDR or INF thread list file to preview how its colours map to this design.</p>}
      {error && (
        <p className="hint" style={{ color: "var(--danger-text)" }}>
          {file.name}: {error}
        </p>
      )}
      {list && (
        <>
          <div className="tl-summary">
            <b>{file.name}</b>
            <span className="badge">{KIND[list.kind] ?? list.kind.toUpperCase()}</span>
            <span className="stat">
              {list.entries.length} thread{list.entries.length === 1 ? "" : "s"} · the design has {blocks.length} colour block{blocks.length === 1 ? "" : "s"}
              {unchanged ? ` · ${unchanged} already match` : ""}
            </span>
          </div>
          {list.entries.length !== blocks.length && blocks.length > 0 && (
            <p className="hint">
              {list.entries.length < blocks.length
                ? `The list is shorter: the last ${blocks.length - list.entries.length} block${blocks.length - list.entries.length === 1 ? " keeps its" : "s keep their"} colour.`
                : `The list is longer: ${list.entries.length - blocks.length} thread${list.entries.length - blocks.length === 1 ? " is" : "s are"} left over — double-check this list belongs to this design.`}
            </p>
          )}
          {chartNeeded && (
            <>
              <p className="hint">
                This list names thread catalogue numbers without colour values — choose the matching thread chart below to look up their colours.
              </p>
              <label className="row" title="Thread chart used to look up colours for the catalogue numbers in this list">
                <span>Match numbers in</span>
                <select className="select" value={chart} onChange={(e) => setChart(e.target.value)}>
                  {charts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  {!charts.some((c) => c.id === chart) && <option value={chart}>{chartLabel(chart)}</option>}
                </select>
              </label>
            </>
          )}
          <div className="tl-list">
            <div className="tl-row" style={{ fontWeight: 600, opacity: 0.7, pointerEvents: "none" }}>
              <span style={{ gridColumn: "1 / 3" }}>Block</span>
              <span style={{ gridColumn: "3 / 4" }}>Current</span>
              <span style={{ gridColumn: "5 / 7" }}>From list</span>
            </div>
            {Array.from({ length: rows }, (_, i) => {
              const b = blocks[i];
              const e = entries[i];
              const same = !!b && !!e?.color && e.color.toLowerCase() === b.color.toLowerCase();
              return (
                <div key={i} className={`tl-row ${same ? "same" : ""}`}>
                  <span className="stat">{i + 1}</span>
                  {sw(b?.color)}
                  <span className="nm" title={b ? label(b) : undefined}>
                    {b ? label(b) || b.color : <span className="stat">unused (design has fewer blocks)</span>}
                  </span>
                  <ArrowRight size={12} className="stat" />
                  {sw(e?.color)}
                  <span className="nm" title={e ? label(e) : undefined}>
                    {!e ? (
                      <span className="stat">keeps its colour</span>
                    ) : e.color ? (
                      label(e) || e.color
                    ) : (
                      <span className="stat">no colour{e.tokens?.length ? ` (“${e.tokens.join(" ")}” not in the chart)` : ""}</span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Dialog>
  );
}
