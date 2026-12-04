// One file per group (npm run test:match sections): the sections, their order,
// what is left out, and the file names.

import type { DesignObject, StitchDocument } from "../types";
import { designSections, fileSlug, hasSections, sectionDoc, sectionFileBase } from "./sections";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};

const obj = (id: string, group?: string, visible = true): DesignObject =>
  ({
    id,
    name: id,
    thread: "t0",
    visible,
    locked: false,
    paths: [],
    stitch: { type: "fill" } as DesignObject["stitch"],
    trimAfter: false,
    stopAfter: false,
    group,
  }) as DesignObject;

const doc = {
  objects: [obj("a", "h1"), obj("b", "h2"), obj("c", "h1"), obj("d", undefined), obj("e", "inner")],
  groupNames: { h1: "Hoop 1 · top left", h2: "Hoop 2 · top right", inner: "Birds" },
  groupParents: { inner: "h2" },
} as unknown as StitchDocument;

const sections = designSections(doc);
check(sections.length === 3, `three sections: h1, h2 and the loose object (${sections.length})`);
check(sections[0].name === "Hoop 1 · top left" && sections[0].ids.join(",") === "a,c", "the first section is the first group in sewing order");
check(sections[1].name === "Hoop 2 · top right" && sections[1].ids.join(",") === "b,e", "a nested group's objects are part of the outer section");
check(sections[2].name === "Ungrouped" && sections[2].ids.join(",") === "d", "objects no group holds go last");

const two = designSections({ ...doc, objects: [obj("a", "h1"), obj("b", "h2")] } as StitchDocument);
check(two.length === 2 && !two.some((s) => s.name === "Ungrouped"), "nothing ungrouped, no ungrouped section");

const none = designSections({ ...doc, objects: [obj("a"), obj("b", undefined, false)] } as unknown as StitchDocument);
check(none.length === 0, "a design without groups has no sections");

const hidden = designSections({ ...doc, objects: [obj("a", "h1", false), obj("b", "h2")] } as unknown as StitchDocument);
check(hidden.length === 1 && hidden[0].ids.join(",") === "b", "a group with nothing visible is left out");

const unnamed = designSections({
  ...doc,
  objects: [obj("a", "g1"), obj("b", "g2")],
  groupNames: undefined,
  groupParents: undefined,
} as unknown as StitchDocument);
check(unnamed.length === 2 && unnamed.every((s) => s.name === "Group"), "unnamed groups get a plain name");

// one section is not worth splitting
check(hasSections(doc), "this design has sections");
check(!hasSections({ ...doc, objects: [obj("a", "h1")] } as StitchDocument), "one section is not a split");

// the section's own document
const part = sectionDoc(doc, sections[0]);
check(part.objects.map((o) => o.id).join(",") === "a,c", "the section document holds its objects only");
check(part.groupNames === undefined && part.groupParents === undefined, "the section document has no groups");
check(doc.objects.length === 5, "the design is unchanged");

// file names
check(fileSlug("Hoop 1 · top left") === "Hoop-1-top-left", `the section's name becomes a file name (${fileSlug("Hoop 1 · top left")})`);
check(fileSlug("Ünïcode & spaces") === "Unicode-spaces", "accents are folded and signs dropped");
check(fileSlug("") === "section", "an empty name still gives a file name");
check(sectionFileBase("My design", sections[0]) === "My design_Hoop-1-top-left", `design and section name join (${sectionFileBase("My design", sections[0])})`);

console.log(failed ? `\n${failed} failed` : "sections: all passed");
