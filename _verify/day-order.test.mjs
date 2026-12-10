// Isaiah, 9 Dec: days added later were numbered after the rest, so a week read
// Day 3, Day 4, Day 1, Day 5, Day 2. Day 1 is the first session of the week.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, [{ name: "WEEKDAY_ORDER", kind: "const" }, "boardDayOrder", "programDayNumber", "dayNameWithoutNumber", "uniqueDayName"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

// Rasaam's program as stored: three full body days, then three aerobic ones added after.
const rasaam = { days: [
  { id: "a", name: "Full Body A", weekday: "Tuesday" }, { id: "b", name: "Full Body B", weekday: "Thursday" },
  { id: "c", name: "Full Body C", weekday: "Sunday" }, { id: "d", name: "Aerobic Conditioning", weekday: "Monday" },
  { id: "e", name: "Aerobic Conditioning 2", weekday: "Wednesday" }, { id: "f", name: "Aerobic Conditioning 3", weekday: "Friday" },
] };
test("numbered Monday first, however the days were added", () => {
  assert.deepEqual(["d", "a", "e", "b", "f", "c"].map(id => H.programDayNumber(rasaam, id)), [1, 2, 3, 4, 5, 6]);
});
test("a stored 'Day 2 —' is dropped beside the app's own number", () => {
  assert.equal(H.dayNameWithoutNumber("Day 2 — Deadlift + Pull-Up"), "Deadlift + Pull-Up");
  assert.equal(H.dayNameWithoutNumber("Full Body A"), "Full Body A");
  assert.equal(H.dayNameWithoutNumber("Day 3"), "Day 3");
});
test("no two days share a name", () => {
  assert.equal(H.uniqueDayName([{ name: "Aerobic Conditioning" }, { name: "Aerobic Conditioning 2" }], "Aerobic Conditioning"), "Aerobic Conditioning 3");
  assert.equal(H.uniqueDayName([{ name: "Lower" }], "Upper"), "Upper");
});
test("the calendar starts its weeks on Monday", () => {
  assert.ok(src.includes('{["M", "T", "W", "T", "F", "S", "S"].map('));
  assert.ok(src.includes("const lead = (new Date(y, m, 1).getDay() + 6) % 7;"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
