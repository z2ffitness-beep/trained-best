// Audit, 7 Dec: a program that ran out said "Week 3 of 1", repeated its final
// week forever, and nobody was told. Now Home and the client list say so.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, ["addDaysISO", "daysBetweenISO", "programEndInfo"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("an 8-week program from Thu 3 Dec ends Wed 27 Jan", () => {
  const p = { startedOn: "2026-12-03", weeks: 8 };
  assert.deepEqual(H.programEndInfo(p, "2026-12-07"), { lastDay: "2027-01-27", daysLeft: 51, ended: false, weeks: 8 });
  assert.equal(H.programEndInfo(p, "2027-01-27").daysLeft, 0);
  assert.equal(H.programEndInfo(p, "2027-01-28").ended, true);
});

test("a one-week fight-week program is over after 7 days", () => {
  const p = { startedOn: "2026-11-25", weeks: 1 };
  assert.equal(H.programEndInfo(p, "2026-12-01").ended, false);
  assert.equal(H.programEndInfo(p, "2026-12-02").ended, true);
});

test("no start date, no claim either way", () => {
  assert.equal(H.programEndInfo({ weeks: 8 }, "2026-12-07"), null);
});

test("Home, the header and the client list use it", () => {
  assert.ok(src.includes("<ProgramEndCard program={myProgram}"));
  assert.ok(src.includes('? "Program finished"'));
  assert.equal((src.match(/<ProgramEndBadge program=\{prog\} \/>/g) || []).length, 2);
  assert.ok(src.includes("Build my next program"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
