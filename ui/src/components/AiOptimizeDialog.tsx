// AI optimise: what the model set up in the environment makes of this
// design's stitch settings, each change ticked or not, then applied. Asking is
// what sends anything anywhere, and it sends the design's settings — not the
// picture or the stitches.

import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { aiAsk, aiLabel, aiSetup, type AiSetup } from "../lib/ai";
import { AI_SYSTEM, applyAiChanges, designBrief, parseAiReply, showValue, userPrompt, type AiChange } from "../lib/aiOptimize";
import { useStore } from "../store";
import { Dialog } from "./ui";

const keyOf = (c: AiChange) => `${c.objectId}:${c.key}`;

export function AiOptimizeDialog({ onClose }: { onClose: () => void }) {
  const [setup, setSetup] = useState<AiSetup | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  const [changes, setChanges] = useState<AiChange[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // `refresh`: ask where the provider is again — a key added to the server's
  // environment since the page loaded is found without a reload
  const load = useCallback(async (refresh = false) => {
    setBusy(true);
    setError("");
    setSummary("");
    setChanges([]);
    setPicked(new Set());
    try {
      setSetup(await aiSetup(refresh));
      const text = await aiAsk({ system: AI_SYSTEM, user: userPrompt(designBrief(useStore.getState().doc)) });
      const reply = parseAiReply(text, useStore.getState().doc);
      setSummary(reply.summary);
      setChanges(reply.changes);
      setPicked(new Set(reply.changes.map(keyOf)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = () => {
    const chosen = changes.filter((c) => picked.has(keyOf(c)));
    if (!chosen.length) return onClose();
    useStore.getState().commit((d) => applyAiChanges(d, chosen));
    useStore.getState().toast(`AI optimise: ${chosen.length} setting${chosen.length === 1 ? " changed" : "s changed"}`, "success");
    onClose();
  };

  const toggle = (key: string, on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const ready = !busy && !error && changes.length > 0;
  return (
    <Dialog
      title="AI optimise"
      onClose={onClose}
      footer={
        ready ? (
          <>
            <button className="btn sm ghost" onClick={() => void load()} title="Ask the model again — it may answer differently">
              Ask again
            </button>
            <button className="btn sm ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn sm primary" disabled={!picked.size} onClick={apply} title="Change the ticked settings; undo (Ctrl+Z) puts them back">
              {picked.size ? `Apply ${picked.size}` : "Apply"}
            </button>
          </>
        ) : undefined
      }
    >
      {busy ? (
        <p className="hint">
          <Sparkles size={13} /> Asking {setup ? aiLabel(setup) : "the AI"} which settings this design would sew better with…
        </p>
      ) : error ? (
        <>
          <p className="hint">{error}</p>
          <button
            className="btn sm"
            onClick={() => void load(true)}
            title="Ask again, and look again for a key added to the server's environment since this page loaded"
          >
            Try again
          </button>
        </>
      ) : (
        <>
          {setup && (
            <p className="hint">
              <Sparkles size={13} /> {aiLabel(setup)} —{" "}
              {setup.via === "server" ? "the key stays in the server's environment" : "the key is built into this page"}. It was sent the design's settings, not
              the stitches or any picture.
            </p>
          )}
          {summary && <p>{summary}</p>}
          {changes.length ? (
            <ul className="ai-changes">
              {changes.map((c) => {
                const key = keyOf(c);
                return (
                  <li key={key}>
                    <input
                      type="checkbox"
                      checked={picked.has(key)}
                      onChange={(e) => toggle(key, e.target.checked)}
                      title="Apply this change"
                      aria-label={`${c.object}: ${c.label}`}
                    />
                    <span>
                      <b>{c.object}</b> · {c.label}: <span className="from">{showValue(c.from, c.unit)}</span> → <b>{showValue(c.to, c.unit)}</b>
                      {c.why && <span className="why">{c.why}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="hint">Nothing to change — the model thinks this design's settings are already sound.</p>
          )}
        </>
      )}
    </Dialog>
  );
}

/** Opens it from the Optimise menu and the command palette. */
export function openAiOptimize() {
  useStore.getState().setDialog("ai");
}
