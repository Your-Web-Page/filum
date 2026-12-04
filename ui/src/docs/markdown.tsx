// A small Markdown reader for the guide: what the wiki pages use — headings,
// paragraphs, lists (nested too), tables, quotes, fenced code, pictures, links
// and <kbd>. No HTML is interpreted, and no other Markdown is invented.

import { useMemo, type ReactNode } from "react";
import { openExternal } from "../lib/platform";
import { docImage, pageById } from "./pages";

/** A page's text as blocks. */
export function Markdown({ text, onPage }: { text: string; onPage: (id: string) => void }) {
  const blocks = useMemo(() => blocksOf(text, onPage), [text, onPage]);
  return <>{blocks}</>;
}

const heading = /^(#{1,4})\s+(.*)$/;
const bullet = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const fence = /^\s*```/;
const rule = /^\s*(---+|\*\*\*+)\s*$/;
const quote = /^\s*>\s?/;
const tableRow = /^\s*\|/;

/** "Hoops and the frame" → "hoops-and-the-frame", for in-page links. */
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function blocksOf(text: string, onPage: (id: string) => void): ReactNode[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const k = () => `b${key++}`;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    // fenced code, taken as it is
    if (fence.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !fence.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(
        <pre key={k()}>
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const h = line.match(heading);
    if (h) {
      const id = slug(h[2]);
      const H = `h${h[1].length}` as "h1" | "h2" | "h3" | "h4";
      out.push(
        <H key={k()} id={id} className={`md-${H}`}>
          {inline(h[2], onPage, `h${key}`)}
        </H>,
      );
      i++;
      continue;
    }
    if (rule.test(line)) {
      out.push(<hr key={k()} />);
      i++;
      continue;
    }
    // a table: a row of cells, then the |---|---| line
    if (tableRow.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const cells = (s: string) =>
        s
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && tableRow.test(lines[i])) body.push(cells(lines[i++]));
      out.push(
        <table key={k()}>
          <thead>
            <tr>
              {head.map((c, n) => (
                <th key={n}>{inline(c, onPage, `th${key}-${n}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r}>
                {row.map((c, n) => (
                  <td key={n}>{inline(c, onPage, `td${key}-${r}-${n}`)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    // a list: its items, with the lists inside them
    if (bullet.test(line)) {
      const [node, next] = listAt(lines, i, line.match(bullet)![1].length, onPage);
      out.push(<div key={k()}>{node}</div>);
      i = next;
      continue;
    }
    // a quote: its lines, blank ones starting a new paragraph
    if (quote.test(line)) {
      const body: string[] = [];
      while (i < lines.length && quote.test(lines[i])) body.push(lines[i++].replace(quote, ""));
      const paragraphs: string[][] = [[]];
      for (const l of body) {
        if (l.trim()) paragraphs[paragraphs.length - 1].push(l);
        else if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
      }
      out.push(
        <blockquote key={k()}>
          {paragraphs
            .filter((p) => p.length)
            .map((p, n) => (
              <p key={n}>{inline(p.join(" "), onPage, `q${key}-${n}`)}</p>
            ))}
        </blockquote>,
      );
      continue;
    }
    // a picture on its own line
    const pic = line.match(/^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (pic) {
      const src = docImage(pic[2]);
      out.push(
        src ? (
          <figure key={k()} className="md-figure">
            <img src={src} alt={pic[1]} loading="lazy" />
            {pic[1] && <figcaption>{pic[1]}</figcaption>}
          </figure>
        ) : (
          <p key={k()} className="md-missing">
            [{pic[1] || "picture"}]
          </p>
        ),
      );
      i++;
      continue;
    }
    // a paragraph, until something else starts
    const body: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !heading.test(lines[i]) &&
      !bullet.test(lines[i]) &&
      !fence.test(lines[i]) &&
      !rule.test(lines[i]) &&
      !quote.test(lines[i]) &&
      !tableRow.test(lines[i]) &&
      !/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(lines[i])
    )
      body.push(lines[i++]);
    out.push(<p key={k()}>{inline(body.join(" "), onPage, `p${key}`)}</p>);
  }
  return out;
}

/** The list at `start` (whose first item is indented `indent`), and where it ends. */
function listAt(lines: string[], start: number, indent: number, onPage: (id: string) => void): [ReactNode, number] {
  const ordered = /^\s*\d+\./.test(lines[start]);
  const items: { text: string; sub: ReactNode[] }[] = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(bullet);
    if (!m) break;
    const ind = m[1].length;
    if (ind < indent) break;
    if (ind > indent) {
      // a list inside the item before it
      const [sub, next] = listAt(lines, i, ind, onPage);
      if (items.length) items[items.length - 1].sub.push(sub);
      i = next;
      continue;
    }
    items.push({ text: m[3], sub: [] });
    i++;
    // an indented line that is not a list item continues this item's text
    while (i < lines.length && lines[i].trim() && !bullet.test(lines[i]) && /^\s+\S/.test(lines[i])) {
      items[items.length - 1].text += ` ${lines[i].trim()}`;
      i++;
    }
  }
  // an indented paragraph after a list inside an item belongs to that item
  while (i < lines.length && items.length && lines[i].trim() && !bullet.test(lines[i]) && /^\s{2,}\S/.test(lines[i])) {
    items[items.length - 1].text += ` ${lines[i].trim()}`;
    i++;
  }
  // a blank line, then an indented paragraph: it still belongs to the item above
  let j = i;
  while (j < lines.length && !lines[j].trim()) j++;
  if (j < lines.length && items.length && !bullet.test(lines[j]) && new RegExp(`^\\s{${indent + 2},}\\S`).test(lines[j])) {
    let extra = "";
    while (j < lines.length && lines[j].trim() && !bullet.test(lines[j])) extra += ` ${lines[j++].trim()}`;
    items[items.length - 1].text += extra;
    i = j;
  }
  const rows = items.map((it, n) => (
    <li key={n}>
      {inline(it.text, onPage, `li${start}-${n}`)}
      {it.sub.length ? <div className="md-sub">{it.sub}</div> : null}
    </li>
  ));
  return [ordered ? <ol key="l">{rows}</ol> : <ul key="l">{rows}</ul>, i];
}

const INLINE = /(!\[[^\]]*\]\([^)]+\))|(\[([^\]]+)\]\(([^)]+)\))|(`([^`]+)`)|(<kbd>([\s\S]*?)<\/kbd>)/g;

/** Emphasised text, code, keys, pictures and links inside a block. */
function inline(text: string, onPage: (id: string) => void, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const i = m.index ?? 0;
    const id = `${key}-${n++}`;
    if (i > at) out.push(...emphasis(text.slice(at, i), onPage, `${id}-t`));
    if (m[1]) {
      const [, alt, src] = m[1].match(/!\[([^\]]*)\]\(([^)]+)\)/)!;
      const url = docImage(src);
      out.push(
        url ? (
          <img key={id} src={url} alt={alt} loading="lazy" className="md-inline-pic" />
        ) : (
          <span key={id} className="md-missing">
            [{alt || "picture"}]
          </span>
        ),
      );
    } else if (m[2]) {
      const href = m[4];
      const label = m[3];
      if (/\.md(#.*)?$/i.test(href)) {
        const page = href
          .replace(/^.*\//, "")
          .replace(/\.md.*$/i, "")
          .toLowerCase();
        out.push(
          pageById(page) ? (
            <a
              key={id}
              href={`#doc-${page}`}
              onClick={(e) => {
                e.preventDefault();
                onPage(page);
              }}
            >
              {inline(label, onPage, `${id}-l`)}
            </a>
          ) : (
            <span key={id} className="md-missing" title="Not part of the built-in guide">
              {label}
            </span>
          ),
        );
      } else if (/^https?:/i.test(href)) {
        out.push(
          <a
            key={id}
            href={href}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              void openExternal(href);
            }}
          >
            {inline(label, onPage, `${id}-l`)}
          </a>,
        );
      } else {
        out.push(
          <a key={id} href={href}>
            {inline(label, onPage, `${id}-l`)}
          </a>,
        );
      }
    } else if (m[5]) out.push(<code key={id}>{m[6]}</code>);
    else if (m[7]) out.push(<kbd key={id}>{m[8]}</kbd>);
    at = i + m[0].length;
  }
  if (at < text.length) out.push(...emphasis(text.slice(at), onPage, `${key}-t${n}`));
  return out;
}

/**
 * Bold and italic, one inside the other too: `**a *b* c**` and `***both***`.
 * A run of stars closes a bold span on its last two stars, so the stars that
 * close an italic span inside it stay in the content.
 */
function emphasis(text: string, onPage: (id: string) => void, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let n = 0;
  while (at < text.length) {
    const star = text.indexOf("*", at);
    if (star < 0) {
      out.push(text.slice(at));
      break;
    }
    let end = star;
    while (text[end] === "*") end++;
    if (end - star >= 2) {
      const close = closingBold(text, end);
      if (close) {
        if (star > at) out.push(text.slice(at, star));
        const id = `${key}-b${n++}`;
        out.push(<strong key={id}>{inline(text.slice(star + 2, close.start), onPage, id)}</strong>);
        at = close.end;
        continue;
      }
    } else {
      const close = closingItalic(text, star + 1);
      if (close >= 0) {
        if (star > at) out.push(text.slice(at, star));
        const id = `${key}-i${n++}`;
        out.push(<em key={id}>{inline(text.slice(star + 1, close), onPage, id)}</em>);
        at = close + 1;
        continue;
      }
    }
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

/** Where a `**` closes: content ends before the run's last two stars. */
function closingBold(text: string, from: number): { start: number; end: number } | null {
  for (let i = from; i < text.length; i++) {
    if (text[i] !== "*") continue;
    let j = i;
    while (text[j] === "*") j++;
    if (j - i >= 2) return { start: j - 2, end: j };
    i = j - 1;
  }
  return null;
}

/** The next single star after `from` (a run of two or more is bold, not italic). */
function closingItalic(text: string, from: number): number {
  for (let i = from; i < text.length;) {
    if (text[i] !== "*") {
      i++;
      continue;
    }
    let j = i;
    while (text[j] === "*") j++;
    if (j - i === 1) return i;
    i = j;
  }
  return -1;
}
