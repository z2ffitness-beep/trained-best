// Isaiah, 20 Dec: clients make their program and disappear; notifications must
// be on "pretty much no matter what... part of the sign up process".
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSource } from "./extract.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readSource(path.join(here, "..", "src", "App.jsx"));
const gate = src.slice(src.indexOf("function PhoneSetupGate("), src.indexOf("function SetupPhoneCard("));
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);
test("only a coach gets Skip for now", () => {
  assert.ok(gate.includes('{status !== "on" && forCoach && ('));
});
test("a client gets past only when their phone can't, or turning on keeps failing", () => {
  assert.ok(gate.includes('const canSkip = forCoach || (support !== "ok" && status !== "blocked" && !(kind === "ios" && !installed)) || failed >= 2;'));
  assert.ok(gate.includes("Your coach needs this on to coach you in the app."));
});
test("still never interrupts a workout or a session being run", () => {
  assert.ok(src.includes('view !== "athlete-workout" && view !== "coach-session" && (\n          <PhoneSetupGate'));
});
for (const [name, fn] of tests) { try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; } }
console.log(`${passed}/${tests.length} passed`);
