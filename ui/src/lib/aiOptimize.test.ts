// The AI optimise checks (npm run test:match aiOptimize): what the model is
// shown, what of its answer is kept, and how the kept changes land.

import type { DesignObject, StitchDocument } from "../types";
import { AI_FIELDS, applyAiChanges, designBrief, parseAiReply, showValue } from "./aiOptimize";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};

const obj = (id: string, name: string, stitch: DesignObject["stitch"], extra: Partial<DesignObject> = {}): DesignObject =>
  ({
    id,
    name,
    thread: "t0",
    visible: true,
    locked: false,
    paths: [
      {
        closed: true,
        nodes: [{ p: [0, 0] }, { p: [10, 0] }, { p: [10, 10] }],
      },
    ],
    stitch,
    ...extra,
  }) as DesignObject;

const doc = {
  name: "Test",
  fabric: "cotton",
  hoop: { name: "100 × 100", width: 100, height: 100 },
  objects: [
    obj("fill", "Leaf", { type: "fill", method: "tatami", angle: 0, rowSpacing: 0.4, maxStitchLength: 3, underlay: false } as DesignObject["stitch"]),
    obj("satin", "Stem", { type: "satin", spacing: 0.4, pullComp: 0.2, centerWalk: false } as unknown as DesignObject["stitch"]),
    obj("run", "Line", { type: "running", length: 2.5, tolerance: 0.2, repeats: 1, beanRepeats: 0 } as DesignObject["stitch"]),
    obj("locked", "Locked", { type: "fill", method: "tatami", angle: 0, rowSpacing: 0.4 } as DesignObject["stitch"], { locked: true }),
  ],
  options: { threadWeight: 40 },
  threads: [],
  groupParents: {},
  groupNames: {},
} as unknown as StitchDocument;

// what the model is shown: every object, its size and the settings it may tune
const brief = designBrief(doc);
check(brief.objects.length === 4, `all four objects are shown (${brief.objects.length})`);
check(brief.threadWeight === 40, "the thread weight is given");
check(brief.fabric === "cotton", "the fabric is given");
const shown = (id: string) => brief.objects.find((o) => o.id === id)!;
check(shown("fill").size.width === 10 && shown("fill").size.height === 10, "the object's size in mm");
check(shown("fill").settings.rowSpacing === 0.4 && shown("fill").settings.underlay === false, "a fill's settings are shown as they are");
check(shown("satin").settings.spacing === 0.4 && shown("satin").settings.centerWalk === false, "a satin's settings are shown");
check(shown("run").settings.length === 2.5, "a running line's settings are shown");
check(shown("locked").locked === true, "a locked object is marked");

// a setting list with a range each
for (const [stitch, fields] of Object.entries(AI_FIELDS))
  for (const f of fields) {
    check(!!f.label, `${stitch}.${f.key} has a name`);
    if (f.kind === "number") check(f.min! < f.max!, `${stitch}.${f.key} has a range (${f.min}–${f.max})`);
  }

// what of an answer is kept: listed settings, in range, on objects that are there and unlocked, once each
const answer = `\`\`\`json
{"summary":"Denser cover on the leaf","changes":[
  {"object":"fill","setting":"rowSpacing","value":0.35,"why":"firmer cover"},
  {"object":"satin","setting":"pullComp","value":0.6,"why":"cotton pulls in"},
  {"object":"locked","setting":"rowSpacing","value":0.5},
  {"object":"nope","setting":"rowSpacing","value":0.5},
  {"object":"fill","setting":"width","value":4},
  {"object":"fill","setting":"underlay","value":"true","why":"soft cotton"},
  {"object":"fill","setting":"rowSpacing","value":0.3},
  {"object":"satin","setting":"spacing","value":2},
  {"object":"run","setting":"length","value":2.5},
  {"object":"run","setting":"beanRepeats","value":0}
]}
\`\`\``;
const reply = parseAiReply(answer, doc);
check(reply.summary === "Denser cover on the leaf", "the summary is read");
check(reply.changes.length === 4, `four of the ten changes are kept (${reply.changes.length})`);
check(reply.changes[0].key === "rowSpacing" && reply.changes[0].to === 0.35, "the fill's row spacing: 0.4 → 0.35");
check(reply.changes[0].from === 0.4 && reply.changes[0].why === "firmer cover", "what it was, and why");
check(reply.changes[1].key === "pullComp" && reply.changes[1].to === 0.6, "the satin's pull compensation: 0.2 → 0.6");
check(reply.changes[2].key === "underlay" && reply.changes[2].to === true, 'a setting on/off is read from "true"');
check(reply.changes[3].key === "spacing" && reply.changes[3].to === 0.8, `the spacing is clamped to its range (${reply.changes[3].to})`);
check(!reply.changes.some((c) => c.objectId === "locked"), "a locked object is left alone");
check(!reply.changes.some((c) => c.key === "width"), "a setting that stitch type has not is dropped");
check(reply.changes.filter((c) => c.objectId === "fill" && c.key === "rowSpacing").length === 1, "one change a setting");

// an answer that is not JSON at all is refused, not guessed at
let refused = "";
try {
  parseAiReply("I would tighten the fill a little.", doc);
} catch (e) {
  refused = (e as Error).message;
}
check(!!refused, "an answer with no JSON is refused");

// the changes land on the design, and the design it came from is untouched
const after = applyAiChanges(doc, reply.changes);
const get = (id: string) => after.objects.find((o) => o.id === id)!.stitch as unknown as Record<string, unknown>;
check(get("fill").rowSpacing === 0.35 && get("fill").underlay === true, "the fill sews at 0.35 mm with underlay");
check(get("satin").pullComp === 0.6 && get("satin").spacing === 0.8, "the satin's settings changed");
check(get("run").length === 2.5, "an unchanged line keeps its stitch length");
check((doc.objects[0].stitch as unknown as Record<string, unknown>).rowSpacing === 0.4, "the design it came from is left as it was");
check(after.objects.length === doc.objects.length, "no object is added or lost");

// how the dialog shows a value
check(showValue(0.35, "mm") === "0.35 mm", "a length with its unit");
check(showValue(true) === "on" && showValue(false) === "off", "a switch as on or off");

console.log(failed ? `${failed} FAILED` : "all passed");
if (failed) throw new Error(`${failed} AI optimise checks failed`);
