// Isaiah, 7 Dec: phone notifications have to be one of the first things a
// client is asked, with how to turn them on. A full screen on every open,
// on phones, until they're on.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readSource(path.join(here, "..", "src", "App.jsx"));
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("it comes up right after sign-in, everywhere but mid-workout", () => {
  assert.ok(/view !== "athlete-workout" && view !== "coach-session" && \(\s*<PhoneSetupGate userId=\{authUserId\} forCoach=\{authed === "coach"\} \/>/.test(src));
});
test("skipping lasts this visit only", () => {
  assert.ok(src.includes('sessionStorage.setItem(PHONE_GATE_SKIP_KEY, "1")'));
  assert.ok(!/localStorage\.setItem\(PHONE_GATE_SKIP_KEY/.test(src));
});
test("every phone situation gets its own steps", () => {
  for (const h of ["Open this in Safari first", "Put Trained.best on your home screen", "Notifications are switched off", "This phone needs an update", "Turn on notifications", "You're set"]) {
    assert.ok(src.includes(h), h);
  }
  assert.ok(src.includes("Add to Home Screen"));
  assert.ok(src.includes("Allow Notifications"));
});
test("computers don't get it", () => {
  assert.ok(src.includes('if (kind === "other" || !userId) return null;'));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
