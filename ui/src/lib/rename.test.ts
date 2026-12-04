// Naming several objects or groups at once (npm run test:match rename): the
// base name, the numbers, and what a single unit gets.

import { baseNameOf, inSewingOrder, renamePlan, renamePreview, startingBase, type RenameUnit } from "./rename";

let failed = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    failed++;
    console.log("FAIL", msg);
  }
};

const unit = (id: string, name: string, kind: RenameUnit["kind"] = "object"): RenameUnit => ({ kind, id, name });
const names = (units: RenameUnit[]) => units.map((u) => u.name).join("|");

check(baseNameOf("Badge 3") === "Badge", `a trailing number goes (${baseNameOf("Badge 3")})`);
check(baseNameOf("Hoop 1 · top left") === "Hoop 1 · top left", "a number inside the name stays");
check(baseNameOf("Sky") === "Sky", "a name without a number is kept");
check(baseNameOf("   ") === "Object", "an empty name still gives one");
check(baseNameOf("Panel-12") === "Panel", "a dash and a number go too");
check(baseNameOf("2") === "2", "a name that is only a number is kept as it is");

const units = [unit("a", "Sky"), unit("b", "Sun"), unit("c", "Lake")];
check(startingBase(units) === "Sky", "the dialog starts from the first name");
check(startingBase([]) === "Object", "with nothing selected, a plain name");

const plan = renamePlan(units, { base: "Badge", start: 1, number: true });
check(names(plan) === "Badge 1|Badge 2|Badge 3", `three units are numbered (${names(plan)})`);
check(plan[0].id === "a" && plan[0].kind === "object", "the units keep their identity");
check(plan.every((u) => u.id !== "a" || u.name !== "Badge 1") === false, "the first gets the first number");

const fromFive = renamePlan(units, { base: "Hoop", start: 5, number: true });
check(names(fromFive) === "Hoop 5|Hoop 6|Hoop 7", `the start number counts (${names(fromFive)})`);

const plain = renamePlan(units, { base: "Bird", start: 1, number: false });
check(names(plain) === "Bird|Bird|Bird", "without numbers every unit gets the name");

const one = renamePlan([unit("a", "Sky")], { base: "Badge", start: 1, number: true });
check(names(one) === "Badge", "one unit is not numbered");

check(names(renamePlan(units, { base: "  ", start: 1, number: true })) === "Object 1|Object 2|Object 3", "a blank name falls back");
check(names(renamePlan(units, { base: "Badge", start: -4, number: true })) === "Badge 0|Badge 1|Badge 2", "a negative start is clamped");

const groups = [unit("g1", "Group", "group"), unit("g2", "Group", "group")];
const groupPlan = renamePlan(groups, { base: "Hoop", start: 1, number: true });
check(groupPlan.every((u) => u.kind === "group") && names(groupPlan) === "Hoop 1|Hoop 2", "groups are named the same way");

const preview = renamePreview(plan, 2);
check(preview.names.join("|") === "Badge 1|Badge 2" && preview.more === 1, "the preview stops after a few names");
check(renamePreview([], 2).more === 0, "an empty plan has nothing more");

// a group and a loose object number in sewing order, whatever order they were listed in
const order = inSewingOrder(
  [unit("loose", "Lake"), unit("g1", "Group", "group")],
  new Map([
    ["g1", 0],
    ["loose", 4],
  ]),
);
check(names(order) === "Group|Lake", `units sort by their first object (${names(order)})`);

console.log(failed ? `\n${failed} failed` : "rename: all passed");
