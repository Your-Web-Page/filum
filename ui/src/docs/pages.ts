// The guide that ships with the app (Help ▸ Docs): the wiki pages in
// docs/wiki, inlined as text by Vite, so it reads offline and in the desktop
// app. Pictures are bundled as assets and only fetched when a page shows them.

import home from "../../../docs/wiki/Home.md?raw";
import gettingStarted from "../../../docs/wiki/Getting-Started.md?raw";
import tour from "../../../docs/wiki/Tour-of-the-Editor.md?raw";
import drawing from "../../../docs/wiki/Drawing-and-Stitch-Types.md?raw";
import lettering from "../../../docs/wiki/Lettering.md?raw";
import threads from "../../../docs/wiki/Threads-and-Colours.md?raw";
import production from "../../../docs/wiki/Production-Tools.md?raw";
import exporting from "../../../docs/wiki/Export-and-Print.md?raw";
import digitize from "../../../docs/wiki/Auto-Digitize.md?raw";
import shortcuts from "../../../docs/wiki/Keyboard-Shortcuts.md?raw";
import faq from "../../../docs/wiki/FAQ.md?raw";
import commandLine from "../../../docs/wiki/Command-Line.md?raw";
import building from "../../../docs/wiki/Building-from-Source.md?raw";

export interface DocPage {
  /** The page's file name, lower case without `.md` ("getting-started"). */
  id: string;
  title: string;
  body: string;
}

/** In reading order; Home links to all of them. */
export const DOC_PAGES: DocPage[] = [
  { id: "home", title: "The guide", body: home },
  { id: "getting-started", title: "Getting started", body: gettingStarted },
  { id: "tour-of-the-editor", title: "Tour of the editor", body: tour },
  { id: "drawing-and-stitch-types", title: "Drawing and stitch types", body: drawing },
  { id: "lettering", title: "Lettering", body: lettering },
  { id: "threads-and-colours", title: "Threads and colours", body: threads },
  { id: "production-tools", title: "Production tools", body: production },
  { id: "export-and-print", title: "Export and print", body: exporting },
  { id: "auto-digitize", title: "Auto-digitize", body: digitize },
  { id: "keyboard-shortcuts", title: "Keyboard shortcuts", body: shortcuts },
  { id: "faq", title: "FAQ", body: faq },
  { id: "command-line", title: "Command line", body: commandLine },
  { id: "building-from-source", title: "Building from source", body: building },
];

export const pageById = (id: string): DocPage | undefined => DOC_PAGES.find((p) => p.id === id);

/** "Getting-Started.md" or "getting-started.md#hoops" → "getting-started". */
export const pageIdFromHref = (href: string) =>
  href
    .replace(/^.*\//, "")
    .replace(/\.md(#.*)?$/i, "")
    .toLowerCase();

/** Every picture in docs/wiki/images, by file name, as a bundled URL. */
const IMAGES = import.meta.glob("../../../docs/wiki/images/*", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

/** The URL of a guide picture (`images/editor.webp`), or "" when the guide has no such file. */
export function docImage(src: string): string {
  const file = src.replace(/^\.?\//, "").replace(/^images\//, "");
  const hit = Object.entries(IMAGES).find(([path]) => path.endsWith(`/${file}`));
  return hit ? hit[1] : "";
}
