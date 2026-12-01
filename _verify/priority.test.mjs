// Isaiah, 1 Dec: his brother's lower back and glutes are weak, and the
// program never knew. Signup now asks for the one thing to work on, in their
// own words, and the program has to work on it every day.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, "..", "src", "App.jsx"), "utf8");
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("asked on the goal screen, for solo and coached athletes, and kept in the profile", () => {
  assert.ok(src.includes('{ step: "🔎 Biggest Priority", label: "The one thing to work on" },'));
  assert.ok(src.includes('goal: ["goals", "priority", "experience"'));
  assert.ok(src.includes('case "🔎 Biggest Priority": {'));
  assert.ok(src.includes('"🎯 Goals", "🔎 Biggest Priority",'), "also in the coach's own training intake");
});

test("the program is told to work on it every day, and the coach sees it", () => {
  assert.ok(src.includes("THEIR #1 PRIORITY, in their own words"));
  assert.ok(src.includes("Every training day must visibly work on it"));
  assert.ok(src.includes('row("Biggest priority", i.priority || null)'));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
