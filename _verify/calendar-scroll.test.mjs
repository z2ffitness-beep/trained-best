// Isaiah, 8 Dec: the calendar scrolls on and on, days can be picked and their
// sessions deleted in one go, and an empty day can take a session.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, [{ name: "WEEKDAY_ORDER", kind: "const" }, "isDayScheduledOn", "isDateInSkipRange", "skipRangeEnd", "endDateFromWeeks", "moveFor", "calendarSessionOn", "programRunsOn", "programPastEnd", "programLastDay", "addDaysISO"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

const prog = { days: [
  { id: "d1", name: "Day 1", weekday: "Monday", exercises: [{}] },
  { id: "d2", name: "Day 2", weekday: "Wednesday", exercises: [{}] },
] };
// Mon 14 Dec 2026, Wed 16 Dec, Thu 17 Dec.
test("a plain scheduled date", () => {
  const x = H.calendarSessionOn(prog, [], "2026-12-14");
  assert.equal(x.day.id, "d1"); assert.equal(x.skipped, false); assert.equal(x.added, false);
  assert.equal(H.calendarSessionOn(prog, [], "2026-12-17"), null);
});
test("a date whose session was deleted shows as deleted, so it can come back", () => {
  const x = H.calendarSessionOn(prog, [{ programDay: "Day 1", fromDate: "2026-12-14", toDate: null, kind: "skip" }], "2026-12-14");
  assert.equal(x.skipped, true); assert.equal(x.day.id, "d1");
});
test("a session added to an empty date for that date only", () => {
  const moves = [{ programDay: "Day 2", fromDate: "2026-12-17", toDate: "2026-12-17", kind: "move" }];
  const x = H.calendarSessionOn(prog, moves, "2026-12-17");
  assert.equal(x.day.id, "d2"); assert.equal(x.added, true);
  assert.equal(H.calendarSessionOn(prog, moves, "2026-12-16").day.id, "d2", "its usual Wednesday is untouched");
});
test("a session moved from Monday to Thursday shows on Thursday, not Monday", () => {
  const moves = [{ programDay: "Day 1", fromDate: "2026-12-14", toDate: "2026-12-17", kind: "move" }];
  assert.equal(H.calendarSessionOn(prog, moves, "2026-12-17").day.id, "d1");
  assert.equal(H.calendarSessionOn(prog, moves, "2026-12-14"), null);
});
test("nothing before the start or after the last week (Isaiah, 9 Dec)", () => {
  const p16 = { ...prog, startedOn: "2026-12-14", weeks: 16 };
  assert.equal(H.calendarSessionOn(p16, [], "2026-12-07"), null, "the Monday before it starts");
  assert.equal(H.calendarSessionOn(p16, [], "2026-12-14").day.id, "d1", "week 1, day 1");
  assert.equal(H.calendarSessionOn(p16, [], "2027-03-29").day.id, "d1", "the Monday of week 16");
  assert.equal(H.calendarSessionOn(p16, [], "2027-04-05"), null, "the Monday after week 16");
  assert.equal(H.programRunsOn({ weeks: 8 }, "2030-01-01"), true, "no start date, no edges");
});

test("the page: scrolling months, select and delete, add, edit, build new, start a program", () => {
  assert.ok(src.includes("new IntersectionObserver("));
  assert.ok(src.includes("Earlier months"));
  assert.ok(src.includes('{selecting ? "Done" : "Select days"}'));
  assert.ok(src.includes("pickedToDelete.forEach(deleteDate)"));
  assert.ok(src.includes("pickedToRestore.forEach(restoreDate)"));
  assert.ok(src.includes('<ChalkDivider label="Add a Session on This Date" />'));
  assert.ok(src.includes("Build a new session for this day"));
  assert.ok(src.includes("Delete this workout day from the program"));
  assert.ok(src.includes(">Start a program</Btn>"));
  assert.ok(!src.includes("setCursor(c =>"), "the month arrows are gone");
});

test("a coach sees a client's program in the same calendar, to look at (9 Dec)", () => {
  assert.ok(src.includes('{ key: "calendar", label: "Calendar" },'));
  assert.ok(src.includes("<CalendarViewPage state={state} setState={setState} nav={nav} client={athlete} />"));
  assert.ok(src.includes("const state = client ? clientWorkoutView(realState, client) : realState;"));
  assert.ok(src.includes("viewOnly={!!client}"));
  assert.ok(src.includes("onDeleteDate={client ? null :"));
});

test("sending clears the box, and the mic can't refill it (9 Dec)", () => {
  assert.ok(src.includes("  const send = async (textArg) => {\n    speech.clear();"));
  assert.equal((src.match(/if \(run !== runRef\.current\) return;/g) || []).length, 2);
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
