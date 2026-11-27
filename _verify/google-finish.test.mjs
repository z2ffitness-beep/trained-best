// Isaiah, 27 Nov: his brother signed in with Google from the login screen and
// "just gets redirected right back to the homepage". The account was made; it
// had no profile, so the app showed the signup role picker, which looked
// exactly like the first screen. Now it says they're signed in and what's left.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, "..", "src", "App.jsx"), "utf8");
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("a signed-in person with no profile is told so on the picker", () => {
  assert.ok(src.includes("You're signed in{existingUser.email ? ` as ${existingUser.email}` : \"\"}"));
  assert.ok(src.includes('{existingUser ? "Finish setting up" : "Get started"}'));
});

test("the link under it signs them out instead of pretending they aren't logged in", () => {
  assert.ok(src.includes("Not you? <span"));
  assert.ok(src.includes("onSwitchToLogin={async () => { await supabase.auth.signOut(); setResumeSetupUser(null); setAuthMode(\"login\"); }}"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
