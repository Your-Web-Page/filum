import { Focus, Video } from "lucide-react";
import { Hoop, Spool, StitchOut } from "../icons/stitch";
import { fit } from "../lib/actions";
import { pxPerMm, validCalibration } from "../lib/screen";
import { closePlayer, openPlayer, recordVideo, usePlayback } from "./StitchOut";
import { useStore } from "../store";
import { fmtTime } from "./ui";
import { STITCH_COLORS, colorSequence, threadUsage } from "../lib/threads";
import { threadTitle } from "./ThreadPicker";

export function BottomBar() {
  const doc = useStore((s) => s.doc);
  const plan = useStore((s) => s.plan);
  // only whether the player is open: the bar doesn't redraw on every stitch while it plays
  const playerOpen = useStore((s) => s.anim.index != null);
  const view = useStore((s) => s.view);
  const activeThread = useStore((s) => s.activeThread);
  const colorFocus = useStore((s) => s.colorFocus);
  const stitchColors = useStore((s) => s.stitchColors);
  const set = useStore((s) => s.set);
  const screenCal = useStore((s) => s.prefs.screenPxPerMm);
  const total = plan?.flags.length ?? 0;
  usePlayback();

  const stats = plan?.stats;
  // threads in sew order (first use), with how many colour blocks each has
  const usage = threadUsage(doc, plan);
  const seq = colorSequence(doc, plan);
  const sewOrder: { t: (typeof doc.threads)[number]; n: number }[] = [];
  for (const b of seq) {
    const t = b.threadId ? doc.threads.find((x) => x.id === b.threadId) : undefined;
    if (!t) continue;
    const hit = sewOrder.find((x) => x.t.id === t.id);
    if (hit) hit.n++;
    else sewOrder.push({ t, n: 1 });
  }
  for (const t of doc.threads) if (!sewOrder.some((x) => x.t.id === t.id) && doc.objects.some((o) => o.thread === t.id)) sewOrder.push({ t, n: 0 });
  // doubling steps from actual size, as a digitizer checks a design at the machine (after the NOVAstitch Designer fork)
  const zooms = [0.5, 1, 2, 4, 6];
  const actual = pxPerMm(screenCal);
  const calibrated = validCalibration(screenCal);
  return (
    <div className="bottombar">
      <div className="swatches">
        {sewOrder.map(({ t, n }, i) => {
          const u = usage.get(t.id);
          return (
            <button
              key={t.id}
              title={`${i + 1}. ${threadTitle(t)}${u && u.stitches ? `\n${u.stitches.toLocaleString()} stitches · ${u.metres.toFixed(1)} m top thread${n > 1 ? ` · sewn in ${n} separate blocks` : ""}` : ""}\nClick: select its objects${colorFocus ? " and show only this colour" : ""} · Double-click: open Thread colours`}
              className={`${activeThread === t.id ? "active" : ""} ${colorFocus && activeThread !== t.id ? "dim" : ""}`}
              style={{ background: t.color }}
              onClick={() => {
                const s = useStore.getState();
                s.select(s.doc.objects.filter((o) => o.thread === t.id).map((o) => o.id));
                s.set({ activeThread: t.id });
              }}
              onDoubleClick={() => useStore.getState().setDialog("threads")}
            >
              {n > 1 && <sub>{n}</sub>}
            </button>
          );
        })}
      </div>
      <div className="color-tools">
        <button
          className={`icon-btn ${colorFocus ? "on" : ""}`}
          style={{ border: 0, width: 24 }}
          aria-label="Focus active colour"
          aria-pressed={colorFocus}
          title={
            !activeThread
              ? "Click a thread swatch first to focus on one colour"
              : colorFocus
                ? "Showing only the active colour — click to show all colours"
                : "Show only the active colour (dim all others)"
          }
          disabled={!activeThread}
          onClick={() => set({ colorFocus: !colorFocus })}
        >
          <Focus size={15} />
        </button>
        <select
          className="select stitch-colors"
          value={stitchColors}
          aria-label="Colour stitches by"
          title="Diagnostic view — colour stitches by thread, stitch length, sew order or object"
          onChange={(e) => set({ stitchColors: e.target.value as typeof stitchColors })}
        >
          {STITCH_COLORS.map((c) => (
            <option key={c.id} value={c.id} title={c.title}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          className="icon-btn"
          style={{ border: 0, width: 24 }}
          aria-label="Thread colours"
          title="Open Thread colours — match spools and manage My threads"
          onClick={() => useStore.getState().setDialog("threads")}
        >
          <Spool size={15} />
        </button>
      </div>
      <div className="vsep" />
      <button className="btn sm" title="Zoom to fit the whole design (Shift+0)" onClick={() => fit("design")}>
        Fit
      </button>
      <button className="icon-btn" aria-label="Fit hoop" title="Zoom to fit the embroidery hoop (0)" onClick={() => fit("hoop")}>
        <Hoop size={15} />
      </button>
      {zooms.map((z) => (
        <button
          key={z}
          className="btn sm ghost bb-zoom"
          style={Math.abs(view.scale / actual - z) < 0.02 ? { color: "var(--accent-text)", fontWeight: "var(--fw-semibold)" } : undefined}
          title={
            z === 1
              ? calibrated
                ? "Zoom to 1× — actual physical size"
                : "Zoom to 1× — only roughly true size until you calibrate the screen (View ▸ Calibrate the screen…)"
              : `Zoom to ${z}× physical size`
          }
          onClick={() => fit(z)}
        >
          {z}×
        </button>
      ))}
      {!calibrated && (
        <button
          className="btn sm ghost bb-zoom bb-cal"
          title="The zoom steps assume 96 dpi, so 1× is only roughly the size it will be sewn — measure a card against the screen once to make it true size"
          onClick={() => useStore.getState().setDialog("screen")}
        >
          Not calibrated
        </button>
      )}
      <div className="vsep" />
      <span className="stat" title="Total stitches, design dimensions and estimated sewing time at the configured machine speed">
        {(stats?.stitches ?? 0).toLocaleString()} stitches
        {stats && <span className="bb-more">{` · ${stats.width.toFixed(0)} × ${stats.height.toFixed(0)} mm · ${fmtTime(stats.seconds)}`}</span>}
      </span>
      <div className="spacer" />
      <button
        className={`btn sm ${playerOpen ? "primary" : ""}`}
        disabled={!total}
        onClick={() => (playerOpen ? closePlayer() : openPlayer())}
        aria-pressed={playerOpen}
        title={
          !total
            ? "Add stitches to preview the stitch-out"
            : playerOpen
              ? "Close the stitch-out player (Esc)"
              : "Open the stitch-out player — a timeline of the colour blocks and their objects; press Play to watch the machine sew it"
        }
      >
        <StitchOut size={14} /> <span className="bb-label">Animate</span>
      </button>
      <button
        className="btn sm"
        onClick={recordVideo}
        disabled={!total}
        title={!total ? "Add stitches to record a stitch-out video" : "Record the stitch-out from the start and save it as a video file"}
      >
        <Video size={14} /> <span className="bb-label">Video</span>
      </button>
    </div>
  );
}
