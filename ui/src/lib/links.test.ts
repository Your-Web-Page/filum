// Trim / Jump / Sew / Automatic over the object's fields, and the plan's connections (npm run test:match).

import { FLAG, NO_OBJECT, type Connection, type DesignObject, type PlanData } from "../types";
import { connectionAfter, connectionAt, describeConnection, hasTie, linkChoiceOf, tiesOf, tiesPatch, withLinkChoice, withTie } from "./links";
import { sewingById, stitchesPerObject } from "./planPerObject";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  } else console.log("ok  ", msg);
};
const o = { id: "a", trimAfter: false } as DesignObject;

check(linkChoiceOf(o) === "auto", "nothing chosen: automatic");
check(linkChoiceOf(withLinkChoice(o, "sew")) === "sew" && withLinkChoice(o, "sew").link === "join", "Sew: link join");
check(withLinkChoice(o, "jump").link === "jump" && !withLinkChoice(o, "jump").trimAfter, "Jump: link jump, no trim after");
const t = withLinkChoice(withLinkChoice(o, "sew"), "trim");
check(t.trimAfter && !("link" in t) && linkChoiceOf(t) === "trim", "Trim: trim after, the link gone");
const back = withLinkChoice(t, "auto");
check(!back.trimAfter && !("link" in back), "Automatic: neither");
check(linkChoiceOf({ trimAfter: true, link: "join" }) === "trim", "trim after wins over a link, as in the engine");
const stop = withLinkChoice({ ...o, stopAfter: true }, "sew");
check(stop.stopAfter === true, "stop after is left as it is");

const conn = (kind: Connection["kind"], from: number, start: [number, number], end: [number, number], visible = false): Connection => ({
  from,
  to: from + 1,
  kind,
  manual: false,
  visible,
  start,
  end,
});
const plan = {
  links: [conn("trim", 0, [0, 0], [10, 0]), conn("sew", 1, [10, 5], [10, 9], true), conn("colorChange", 2, [0, 20], [10, 20])],
} as unknown as PlanData;
const doc = { objects: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }] as DesignObject[] };
check(connectionAfter(plan, doc, "b")?.kind === "sew" && connectionAfter(plan, doc, "d") === undefined, "the connection after an object");
check(describeConnection(plan.links![0]) === "trimmed (10.0 mm gap)" && describeConnection(plan.links![1]).endsWith("and it shows"), "said in words");
check(connectionAt(plan, [5, 0.3], 0.5)?.kind === "trim" && connectionAt(plan, [5, 2], 0.5) === undefined, "hit near the line only");
check(connectionAt(plan, [5, 20], 1) === undefined, "colour changes are not offered");

// lock stitches at the ends
check(tiesOf({}) === "both" && hasTie("both", "start") && hasTie("end", "end") && !hasTie("end", "start"), "no ties set: both ends");
check(withTie("both", "start", false) === "end" && withTie("end", "end", false) === "none", "an end turned off");
check(withTie("none", "start", true) === "start" && withTie("start", "end", true) === "both", "an end turned on");
check(tiesPatch("both").ties === undefined && tiesPatch("none").ties === "none", "both is stored as no field");

// stitches per object from the plan records (jumps and commands are not stitches)
const J = FLAG.JUMP;
const recs = {
  flags: new Uint8Array([J, 0, 0, FLAG.TRIM, J, 0, FLAG.TIE, FLAG.END]),
  objects: new Uint32Array([0, 0, 0, 0, 2, 2, 2, NO_OBJECT]),
};
const per = stitchesPerObject(recs);
check([...per].join() === "2,0,2" && stitchesPerObject(recs) === per, "stitches per object, once per plan");
const sewing = sewingById(doc, { ...recs, links: plan.links } as unknown as PlanData);
check(sewing.get("a")?.stitches === 2 && sewing.get("b")?.after?.kind === "sew" && sewing.get("d")?.after === undefined, "sewing by object id");

console.log(failed ? `${failed} FAILED` : "all passed");
if (failed) throw new Error(`${failed} link checks failed`);
