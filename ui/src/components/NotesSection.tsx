// Selection ▸ Notes: the digitiser's note about one object. Saved with the
// design, never stitched, and written when the field is left so that typing is
// one undo step rather than one per letter.

import { useEffect, useState } from "react";
import { useStore } from "../store";
import type { DesignObject } from "../types";
import { Section } from "./ui";

const IS_MAC = typeof navigator !== "undefined" && navigator.platform.toLowerCase().includes("mac");

export function NotesSection({ o }: { o: DesignObject }) {
  const [text, setText] = useState(o.note ?? "");
  useEffect(() => setText(o.note ?? ""), [o.id, o.note]);
  const save = () => {
    if ((o.note ?? "") !== text) useStore.getState().updateObject(o.id, { note: text.trim() || undefined });
  };
  return (
    <Section title="Notes">
      <textarea
        className="input"
        style={{ width: "100%", minHeight: 54 }}
        placeholder="A note about this object — a client's instruction, a thread to match…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          // the blur saves; saving here too would write the note twice
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.blur();
        }}
        aria-label="Note about this object"
      />
      <p className="hint" style={{ margin: "4px 0 0" }}>
        Saved with the design and never stitched — written when you click away ({IS_MAC ? "⌘" : "Ctrl"}+Enter saves too).
      </p>
    </Section>
  );
}
