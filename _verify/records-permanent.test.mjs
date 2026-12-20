// Isaiah, 19 Dec: "the app has to remember clients' progress and personal
// records over time; other apps I used forgot PRs."
//
// Two ways records could be lost here, both closed:
//   1. One lift written two ways ("Pull Ups" / "Pull-Up", "Back Squat" /
//      "Barbell Back Squat") split its history, so its record looked reset.
//   2. Supabase returns at most 1,000 rows a request, so a coach's screens
//      lost a roster's oldest sessions, and the records in them.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, [
  { name: "LB_PER_KG", kind: "const" }, { name: "E1RM_REP_CEILING", kind: "const" },
  { name: "LIFT_SPELLINGS", kind: "const" }, { name: "sameLift", kind: "const" },
  { name: "KG_DISPLAY_STEP", kind: "const" }, "displayWeight",
  "normalizeExerciseName", "liftKey", "convertWeight", "wasLifted", "topSetWeight", "formatWeight",
  "estimateOneRepMax", "exerciseHistory", "trainedExercises", "priorBest", "bestLoggedWeight", "lastLoggedSets",
  "selectAllRows",
]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("every spelling of a lift is the same lift", () => {
  const same = [
    ["Pull Ups", "Pull-Up", "pullups", "Pull Up"],
    ["Back Squat", "Barbell Back Squat", "back squat", "Back Squat Ramp-Up Sets", "Back Squat (heavy)"],
    ["DB Bench Press", "Dumbbell Bench Press", "Dumbbell Bench Press (neutral)"],
    ["RDL", "Romanian Deadlift", "Barbell Romanian Deadlift", "RDL Ramp-Up Sets"],
    ["KB Swings", "Kettlebell Swing", "Kettlebell Swings"],
    ["Trap-Bar Deadlift", "Trap Bar Deadlift", "Hex Bar Deadlift"],
    ["Dumbbell Bicep Curl", "Dumbbell Biceps Curl", "DB Biceps Curls"],
    ["Bird Dogs", "Bird Dog"],
    ["Walking Lunges", "Walking Lunge"],
    ["Isometric Squat", "ISO Squat"],
  ];
  for (const group of same) for (const n of group) assert.equal(H.liftKey(n), H.liftKey(group[0]), `${n} vs ${group[0]}`);
});
test("a different variation keeps its own record", () => {
  const different = [
    ["Back Squat", "Front Squat"], ["Back Squat", "Paused Back Squat"], ["Back Squat", "Eccentric Squat"],
    ["Bench Press", "Dumbbell Bench Press"], ["Bench Press", "Incline Bench Press"], ["Deadlift", "Romanian Deadlift"],
    ["Pull Up", "Chin Up"], ["Overhead Press", "Push Press"], ["Isometric Squat", "Back Squat"],
  ];
  for (const [a, b] of different) assert.notEqual(H.liftKey(a), H.liftKey(b), `${a} vs ${b}`);
});

// A year of training for three clients, with the AI renaming lifts midway.
const set = (weight, reps, unit = "lb") => ({ weight, reps, unit, done: true });
function year(client, startLb, names) {
  const logs = [];
  for (let wk = 0; wk < 52; wk++) {
    const d = new Date(Date.UTC(2026, 0, 5 + wk * 7)).toISOString().slice(0, 10);
    const name = names[Math.floor(wk / (52 / names.length))];
    logs.push({ id: `${client}-${wk}`, user_id: client, date: d, exercises: [{ name, sets: [set(startLb + wk * 5, 5), set(startLb + wk * 5, 5)] }] });
  }
  return logs;
}
const logs = [
  ...year("a", 135, ["Back Squat", "Barbell Back Squat", "Back Squat Ramp-Up Sets", "back squat"]),
  ...year("b", 45, ["Pull Ups", "Pull-Up", "pullups"]),
  ...year("c", 95, ["RDL", "Romanian Deadlift", "Barbell Romanian Deadlift"]),
];
if (logs[0].exercises[0].sets[0].done !== true) throw new Error("fixture");

test("a year of renamed lifts still gives one record each, the true best", () => {
  // wasLifted decides what counts as ticked; use whatever it accepts.
  const ticked = (s) => H.wasLifted(s);
  assert.ok(logs.every(l => l.exercises[0].sets.every(ticked)), "fixture sets count as lifted");
  const a = logs.filter(l => l.user_id === "a"), b = logs.filter(l => l.user_id === "b"), c = logs.filter(l => l.user_id === "c");
  assert.equal(H.priorBest("Back Squat", a).weightLb, 135 + 51 * 5);
  assert.equal(H.priorBest("Barbell Back Squat", a).weightLb, 135 + 51 * 5);
  assert.equal(H.priorBest("Pull Up", b).weightLb, 45 + 51 * 5);
  assert.equal(H.bestLoggedWeight("Romanian Deadlift", c, "lb"), 95 + 51 * 5);
  assert.equal(H.exerciseHistory("Back Squat", a).length, 52, "every session is in the history");
  assert.equal(H.lastLoggedSets("RDL", c).sets[0].weight, 95 + 51 * 5);
  const names = H.trainedExercises(a);
  assert.equal(names.length, 1, "one row on the Progress screen, not four");
  assert.equal(names[0].sessions, 52);
});

test("every row comes back, however many there are", async () => {
  const table = Array.from({ length: 2600 }, (_, i) => ({ id: i }));
  let calls = 0;
  const build = () => ({ range: async (from, to) => { calls++; return { data: table.slice(from, to + 1), error: null }; } });
  const { data, error } = await H.selectAllRows(build);
  assert.equal(error, null);
  assert.equal(data.length, 2600);
  assert.equal(calls, 3);
  const one = await H.selectAllRows(() => ({ range: async () => ({ data: [{ id: 1 }], error: null }) }));
  assert.equal(one.data.length, 1);
});
test("every history load pages past a thousand", () => {
  assert.equal((src.match(/selectAllRows\(\(\) => supabase\.from\("workout_logs"\)/g) || []).length, 2);
  assert.ok(src.includes('const { data: rows } = await selectAllRows(() => supabase\n      .from("workout_logs")'));
  assert.equal((src.match(/selectAllRows\(\(\) => supabase\.from\("progress_entries"\)/g) || []).length, 2);
  assert.equal((src.match(/selectAllRows\(\(\) => supabase\.from\("session_checkins"\)/g) || []).length, 2);
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
