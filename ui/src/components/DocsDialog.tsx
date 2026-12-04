// Help ▸ Docs: the guide that ships with the app, page by page, with a search
// across every page and links that stay inside the reader.

import { useCallback, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { DOC_PAGES, pageById } from "../docs/pages";
import { Markdown } from "../docs/markdown";
import { Dialog } from "./ui";

export function DocsDialog({ onClose }: { onClose: () => void }) {
  const [id, setId] = useState("home");
  const [q, setQ] = useState("");
  const [back, setBack] = useState<string[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const open = useCallback(
    (next: string) => {
      if (!pageById(next)) return;
      // a page opened from a link or the list shows itself, not the search results
      setQ("");
      setBack((b) => [...b.slice(-19), id]);
      setId(next);
      body.current?.scrollTo({ top: 0 });
    },
    [id],
  );
  const query = q.trim().toLowerCase();
  const words = query ? query.split(/\s+/) : [];
  const pages = useMemo(
    () => (words.length ? DOC_PAGES.filter((p) => words.every((w) => `${p.title} ${p.body}`.toLowerCase().includes(w))) : DOC_PAGES),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the query is what the words come from
    [query],
  );
  const shown = pages.find((p) => p.id === id) ?? pages[0] ?? null;
  const backId = back[back.length - 1];
  const backLabel = backId ? pageById(backId)?.title : undefined;
  const goBack = () => {
    if (!backId) return;
    setBack((b) => b.slice(0, -1));
    setId(backId);
    body.current?.scrollTo({ top: 0 });
  };
  return (
    <Dialog wide title="Documentation" onClose={onClose}>
      <div className="docs">
        <aside className="docs-list">
          <input
            className="input docs-search"
            placeholder="Search the guide…"
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search the guide"
          />
          <div className="docs-count hint">{words.length ? `${pages.length} page${pages.length === 1 ? "" : "s"} match` : `${DOC_PAGES.length} pages`}</div>
          {pages.map((p) => (
            <button key={p.id} className={`docs-tab ${shown?.id === p.id ? "on" : ""}`} onClick={() => open(p.id)} title={p.title}>
              {p.title}
            </button>
          ))}
          {!pages.length && <p className="hint">Nothing matches “{q.trim()}”.</p>}
        </aside>
        <div className="docs-body" ref={body}>
          {shown ? (
            <>
              {back.length > 0 && (
                <button className="btn sm ghost docs-back" onClick={goBack} title={`Back to ${backLabel}`}>
                  <ArrowLeft size={13} /> {backLabel}
                </button>
              )}
              <Markdown text={shown.body} onPage={open} />
            </>
          ) : (
            <p className="hint">Type a word the guide uses, such as “hoop”, “satin” or “export”.</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
