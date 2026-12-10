// Isaiah, 8 Dec: the AI one tap away on every screen.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, ["assistantOptions", "claimsAChange"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

const programs = [{ id: "p0", name: "Mine" }, { id: "p1", name: "Mitch's" }, { id: "p2", name: "Rasaam's" }];
test("a coach gets their own training and every client with a program", () => {
  const o = H.assistantOptions({ me: { program: "p0" }, programs, athletes: [{ id: "a1", name: "Mitchell", program: "p1" }, { id: "a2", name: "Rasaam", program: "p2" }, { id: "a3", name: "New", program: null }] }, true);
  assert.deepEqual(o.map(x => x.key), ["me", "a1", "a2"]);
  assert.ok(o.every(x => !x.readOnly));
});
test("a client with a coach can ask but not change", () => {
  const o = H.assistantOptions({ me: { program: "p1", coachId: "c1" }, programs, athletes: [] }, false);
  assert.equal(o.length, 1); assert.equal(o[0].readOnly, true);
});
test("someone training alone can change their own", () => {
  const o = H.assistantOptions({ me: { program: "p1", coachId: null }, programs }, false);
  assert.equal(o[0].readOnly, false);
});
test("it is on every screen but mid-workout and the message boxes, and asking-only never changes anything", () => {
  assert.ok(src.includes('<AIAssistant state={state} setState={setState} view={view} navParam={navParam} isCoach={authed === "coach"} userId={authUserId} />'));
  assert.ok(src.includes('new Set(["athlete-workout", "coach-session", "coach-messages", "athlete-ai"])'));
  assert.ok(src.includes("const ops = !readOnly && Array.isArray(parsed?.ops) ? parsed.ops : [];"));
  assert.ok(src.includes('view === "coach-athlete-detail" && options.some(o => o.key === navParam) ? navParam : null'), "a client's page opens on that client");
});

test("the AI button sits above a day's session sheet, and a workout has a Back arrow (9 Dec)", () => {
  assert.ok(src.includes('className="fixed z-[52] rounded-full flex items-center justify-center gap-1.5 font-bold text-[14px]"'));
  assert.ok(src.includes("onBack={onExit || (() => nav.back())}"));
  assert.ok(src.includes('aria-label="Back"'));
  assert.ok(src.includes("navHistory.current = [...navHistory.current.slice(-30), { view, param: navParam }];"));
});

test("the program stays in view while the AI is open (9 Dec)", () => {
  assert.ok(!src.includes('<div className="fixed inset-0 z-[55]" style={{ background: "rgba(0,0,0,.45)" }} onClick={close} />'), "no dark cover over the page");
  assert.ok(src.includes(`const AI_HALF_HEIGHT = "46dvh";`));
  assert.ok(src.includes('root.style.setProperty("--ai-pad-bottom", bottom);'));
  assert.ok(src.includes('maxHeight: "calc(88dvh - var(--ai-pad-bottom, 0px) * 0.88)",'), "a day's sheet sits above the panel");
  assert.ok(src.includes('{tall ? <><ChevronDown size={12} /> Show the program</> : <><ChevronUp size={12} /> Bigger chat</>}'));
});

test("a reply can't claim a change it didn't make, and Undo asks first (9 Dec)", () => {
  assert.equal(H.claimsAChange("Got it, 50 minutes in the final four weeks. Updated the third conditioning block."), true);
  assert.equal(H.claimsAChange("Weeks 9 to 12 now read 50 minutes."), true);
  assert.equal(H.claimsAChange("Day 1 works on hinge strength and power."), false);
  assert.ok(src.includes("if (!ops.length && !readOnly && claimsAChange(reply)) {"));
  assert.ok(src.includes('{confirmUndo ? "Tap again to undo" : "Undo"}'));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
