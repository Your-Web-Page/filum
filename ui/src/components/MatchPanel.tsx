// How threads are matched to spools when fitting: presets and every option of
// lib/threadMatch.ts, with a live preview of the result (nothing changes
// until "Fit all").

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fitTargetId, loadMatchOptions, myLines, previewFit, saveMatchOptions, useMyThreads, type FitTarget } from "../lib/threads";
import { MATCH_PRESETS, type MatchOptions } from "../lib/threadMatch";
import { useStore } from "../store";
import { Grip, Num, placeNear, Row, Slider, Toggle, useDismiss, useMovable } from "./ui";

const PRESET_HINT: Record<string, string> = {
  faithful: "Closest overall spool for every colour by colour difference (ΔE).",
  hue: "Prioritises hue accuracy — orange stays orange, even if slightly lighter or darker.",
  vivid: "Favours richer, more saturated spools because thread on fabric reads duller than a screen.",
  distinct: "Gives every colour its own spool while preserving light-to-dark order and contrast.",
  few: "Picks the best 6 spools for the whole design to minimise colour changes.",
};

/** The match options, shared by the panel and the fit (localStorage). */
export function useMatchOptions(): [MatchOptions, (p: Partial<MatchOptions>, preset?: MatchOptions["preset"]) => void] {
  const [o, setO] = useState(loadMatchOptions);
  const set = (p: Partial<MatchOptions>, preset: MatchOptions["preset"] = "custom") => {
    setO((cur) => {
      const next = { ...cur, ...p, weights: { ...cur.weights, ...(p.weights ?? {}) }, preset };
      saveMatchOptions(next);
      return next;
    });
  };
  return [o, set];
}

const presetLabel = (id: MatchOptions["preset"]) => MATCH_PRESETS.find((p) => p.id === id)?.label ?? "Custom";

export function MatchButton({
  target,
  opts,
  set,
}: {
  target: FitTarget;
  opts: MatchOptions;
  set: (p: Partial<MatchOptions>, preset?: MatchOptions["preset"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={btn}
        className={`btn sm ${open ? "on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        title="Adjust how design colours are matched to spools (previewed before applying)"
      >
        <SlidersHorizontal size={13} /> {presetLabel(opts.preset)}
        <ChevronDown size={12} />
      </button>
      {open && btn.current && <MatchPanel anchor={btn.current} target={target} opts={opts} set={set} onClose={() => setOpen(false)} />}
    </>
  );
}

function MatchPanel({
  anchor,
  target,
  opts,
  set,
  onClose,
}: {
  anchor: HTMLElement;
  target: FitTarget;
  opts: MatchOptions;
  set: (p: Partial<MatchOptions>, preset?: MatchOptions["preset"]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const doc = useStore((s) => s.doc);
  const mine = useMyThreads();
  const brands = myLines(mine).map((b) => b.brand);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewFit>>>(null);
  const mv = useMovable("match");
  useLayoutEffect(() => {
    setPos(placeNear(anchor.getBoundingClientRect(), 360, { height: 560, margin: 0, flip: false }));
  }, [anchor]);
  useDismiss(true, onClose, [ref, anchor]);
  // live preview of the fit with these options
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => previewFit(target, opts).then((p) => live && setPreview(p)), 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTargetId(target), opts, doc]);
  const isMine = target.kind === "mine";
  const preferOwnedTitle = isMine
    ? "Already fitting to My threads — this option only applies when fitting to a thread chart"
    : "When fitting to a thread chart, favour spools you already own in My threads on close matches";
  const noBrands = !brands.length;
  const preferBrandTitle = noBrands
    ? "Add spools with brand names to My threads first to prefer a brand"
    : "Give spools from this brand a slight edge on close colour matches";
  return createPortal(
    <div
      className="popover match-panel"
      ref={ref}
      style={{ ...pos, transform: mv.moved ? `translate(${mv.off[0]}px, ${mv.off[1]}px)` : undefined }}
      data-movable
    >
      <Grip grip={mv.grip} label="Thread matching" />
      <div className="mp-presets">
        {MATCH_PRESETS.map((p) => (
          <button key={p.id} className={opts.preset === p.id ? "on" : ""} title={PRESET_HINT[p.id] ?? p.hint} onClick={() => set(p.opts, p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <p className="hint">{PRESET_HINT[opts.preset] ?? "Custom matching settings."}</p>

      <div className="mp-sec">Colour difference</div>
      <Row label="Lightness" title="How strongly brightness differences count (1.0 = balanced; higher keeps dark and light tones closer)">
        <Slider min={0.25} max={3} step={0.05} value={opts.weights.l} onChange={(v) => set({ weights: { ...opts.weights, l: v } })} />
      </Row>
      <Row label="Saturation" title="How strongly vividness differences count (1.0 = balanced; higher avoids duller or greyer substitutes)">
        <Slider min={0.25} max={3} step={0.05} value={opts.weights.c} onChange={(v) => set({ weights: { ...opts.weights, c: v } })} />
      </Row>
      <Row label="Hue" title="How strongly hue shifts count, such as orange turning red (1.0 = balanced; higher stays in the same colour family)">
        <Slider min={0.25} max={3} step={0.05} value={opts.weights.h} onChange={(v) => set({ weights: { ...opts.weights, h: v } })} />
      </Row>
      <Row
        label="Saturation boost"
        title="Boost target colour saturation before matching — thread on fabric reads duller than colours on screen (0% = no boost)"
      >
        <Slider
          min={0}
          max={60}
          step={5}
          digits={0}
          unit="%"
          value={Math.round(opts.saturationBias * 100)}
          onChange={(v) => set({ saturationBias: +(v / 100).toFixed(2) })}
        />
      </Row>

      <div className="mp-sec">Keep colours apart</div>
      <Row label="One spool each" title="Assign a different spool to each design colour whenever enough spools are available">
        <Toggle on={opts.unique} onChange={(v) => set({ unique: v })} />
      </Row>
      <Row
        label="Min. distance"
        title="Keep fitted colours at least this far apart in colour difference (ΔE) — colours that started closer may still share a spool"
      >
        <Slider min={0} max={20} step={1} digits={0} unit="ΔE" value={opts.minSeparation} onChange={(v) => set({ minSeparation: v })} />
      </Row>
      <Row label="Light order" title="Keep lighter design colours on lighter spools than darker ones so shading never inverts">
        <Toggle on={opts.keepLightOrder} onChange={(v) => set({ keepLightOrder: v })} />
      </Row>
      <Row label="Neighbour contrast" title="Preserve visual contrast between colours that touch each other in the design">
        <Toggle on={opts.keepContrast} onChange={(v) => set({ keepContrast: v })} />
      </Row>

      <div className="mp-sec">Spools</div>
      <Row label="Spool budget" title="Limit the whole design to at most this many spools (0 = no limit) — reduces colour changes at the machine">
        <span className="dz-inline">
          <Num value={opts.budget} min={0} max={64} step={1} digits={0} onChange={(v) => set({ budget: Math.round(v) })} />
          <span className="stat">{opts.budget ? "spools" : "no limit"}</span>
        </span>
      </Row>
      <Row label="Prefer owned" title={preferOwnedTitle}>
        <button
          type="button"
          className={`toggle ${opts.preferOwned ? "on" : ""}`}
          disabled={isMine}
          aria-pressed={opts.preferOwned}
          title={preferOwnedTitle}
          onClick={() => set({ preferOwned: !opts.preferOwned })}
        />
      </Row>
      <Row label="Prefer brand" title={preferBrandTitle}>
        <select className="select" value={opts.preferBrand} disabled={noBrands} title={preferBrandTitle} onChange={(e) => set({ preferBrand: e.target.value })}>
          <option value="">Any</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Fabric aware" title="Avoid spools that nearly match the canvas fabric colour so stitches don't disappear into the background">
        <span className="dz-inline">
          <Toggle on={opts.fabricAware} onChange={(v) => set({ fabricAware: v })} title="Avoid spools too close to the canvas fabric colour" />
          {opts.fabricAware && (
            <span title="Minimum colour difference (ΔE) from the canvas fabric — higher values keep threads standing out more clearly">
              <Num value={opts.fabricMinDelta} min={2} max={30} step={1} digits={0} unit="ΔE" onChange={(v) => set({ fabricMinDelta: v })} />
            </span>
          )}
        </span>
      </Row>

      <div className="mp-preview">
        {preview ? (
          <>
            <span>
              <span title="Average colour difference (ΔE) across matched threads — < 1 invisible, < 3 barely noticeable in thread">
                ΔE avg <b>{preview.mean.toFixed(1)}</b>
              </span>{" "}
              ·{" "}
              <span title="Largest colour difference (ΔE) among matched threads — > 6 is visibly different">
                worst <b className={preview.worst > 6 ? "far" : ""}>{preview.worst.toFixed(1)}</b>
              </span>
            </span>
            <span>
              <span title="Total distinct spools used across the design">
                <b>{preview.spools}</b> spool{preview.spools === 1 ? "" : "s"}
              </span>
              {preview.merged ? <span title="Threads sharing the same spool (sewn together as one colour)"> · {preview.merged} merged</span> : ""}
              {preview.poor ? <span title="Threads with no close spool match (ΔE > 6)"> · {preview.poor} poor</span> : ""}
            </span>
          </>
        ) : (
          <span className="stat">
            {target.kind === "mine" && !mine.length
              ? "No spools in My threads yet — add the spools you own there, or fit to a thread chart instead"
              : "Calculating preview…"}
          </span>
        )}
      </div>
      <p className="hint" style={{ margin: "4px 2px 0" }}>
        Preview — click Fit all to apply
      </p>
    </div>,
    document.body,
  );
}
