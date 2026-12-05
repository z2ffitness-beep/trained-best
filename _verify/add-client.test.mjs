// A user's request, 5 Dec: add clients by name and phone or email, send them
// a text or email to accept, fix the join code for someone already signed in,
// and one icon per card on Profile.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
globalThis.window = { location: { origin: "https://trained-best.vercel.app", search: "" } };
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 }, configurable: true });
const H = await load(APP, ["clientInviteLink", "clientInviteMessage", "smsHref", "mailHref", "isIOSDevice"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("the invite carries the coach's code and the client's first name", () => {
  assert.equal(H.clientInviteLink("4FMDPU", "Jordan Smith"), "https://trained-best.vercel.app/?join=4FMDPU&name=Jordan");
  const m = H.clientInviteMessage({ code: "4FMDPU", coachName: "Isaiah Fearon", clientName: "Jordan Smith" });
  assert.match(m, /^Hi Jordan, it's Isaiah Fearon\./);
  assert.match(m, /\?join=4FMDPU&name=Jordan/);
  assert.match(m, /coach code, it's 4FMDPU/);
});

test("Messages and Mail open with the invite written", () => {
  assert.equal(H.smsHref("(416) 555-0123", "hi there"), "sms:4165550123&body=hi%20there");
  const mail = H.mailHref("jo@x.com", "hi", "Isaiah");
  assert.ok(mail.startsWith("mailto:jo%40x.com?subject=Isaiah%20invited%20you"));
});

test("Add a Client takes a name and a phone or email", () => {
  assert.ok(src.includes('<AddClientSheet inviteCode={inviteCode} coachName={state.coachProfile?.name} />'));
  assert.ok(src.includes('<Field label="Phone number or email">'));
});

test("someone signed in who opens a join link is asked to accept", () => {
  assert.ok(src.includes('{authed && legalAgreed && <JoinLinkPrompt state={state} setState={setState} isCoach={authed === "coach"} userId={authUserId} />}'));
  assert.ok(src.includes("wants to coach you"));
  assert.ok(src.includes("this account can't join"), "a coach account is told why, not left guessing");
});

test("Profile cards show one icon each", () => {
  assert.ok(!/<StatCard icon=\{\w+\} label="[^\x00-\x7F]/.test(src));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
