// Isaiah, 10 Dec: "If I put in the request, the change needs to be made under
// all circumstances." Adjust with AI runs on the server now, with the app's own
// functions lifted from App.jsx.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const src = readSource(path.join(root, "src", "App.jsx"));
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("the server's copy of the change logic matches App.jsx", () => {
  const out = execFileSync("node", [path.join(root, "scripts", "gen-adjust-core.mjs"), "--check"], { encoding: "utf8" });
  assert.match(out, /up to date/);
});

const mod = await import(path.join(root, "api", "adjust.js"));
const row = {
  id: "11111111-2222-4333-8444-555555555555", name: "Rassam Full Body Power Program", weeks: 12, phases: null,
  started_on: "2026-12-15", athlete_id: "a1", coach_id: "c1",
  days: [{ name: "Full Body A", weekday: "Tuesday", exercises: [{ name: "Trap Bar Deadlift", phase: "compound", sets: 4, reps: "5", rpe: 7 }] }],
};
function harness(aiReply) {
  const calls = [];
  const db = async (p, opts = {}) => { calls.push({ p, ...opts }); return { ok: true, status: 200, data: p.startsWith("programs") ? [{ id: row.id }] : null }; };
  globalThis.fetch = async (url) => {
    assert.match(String(url), /api\.anthropic\.com/);
    const body = `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: JSON.stringify(aiReply) } })}\n\n`;
    return new Response(new Blob([body]).stream(), { status: 200 });
  };
  return { db, calls };
}

test("a request is made and saved with the phone gone: program saved, client told, reply filled in", async () => {
  const { db, calls } = harness({ reply: "Added Aerobic Conditioning A on Monday, 30 then 40 then 50 minutes.", ops: [
    { op: "add_day", id: "mon", name: "Aerobic Conditioning A", weekday: "Monday" },
    { op: "add_exercise", id: "c", days: ["mon"], exercise: { name: "Bike Intervals", section: "aerobic", sets: 1, reps: "30 min" } },
    { op: "update_exercises", exercises: ["c"], set: { reps: "40 min" }, weeks: [5, 8] },
  ] });
  await mod.runAdjust({ db, apiKey: "k", row, history: [], request: "add conditioning", readOnly: false, pendingId: "p1", summaryFor: r => r });
  const save = calls.find(c => c.p.startsWith("programs?id=eq."));
  assert.ok(save, "the program is saved");
  assert.equal(save.body.days.length, 2);
  assert.equal(save.body.days[1].name, "Aerobic Conditioning A");
  assert.equal(save.body.days[1].exercises[0].name, "Bike Intervals", "saved by name, as the app saves");
  assert.ok(calls.some(c => c.p === "rpc/notify_athlete_program_changed"), "the client hears about it");
  const done = calls.find(c => c.p === "program_ai_messages?id=eq.p1");
  assert.equal(done.body.changes.workouts > 0, true);
  assert.equal(done.body.changes.pending, undefined, "no longer working on it");
  assert.equal(done.body.changes.before.days.length, 1, "Undo can put it back");
});

test("a client of a coach can ask, and nothing is saved whatever comes back", async () => {
  const { db, calls } = harness({ reply: "Day A trains the hinge.", ops: [{ op: "rename_program", name: "x" }] });
  await mod.runAdjust({ db, apiKey: "k", row, history: [], request: "what is day A for", readOnly: true, pendingId: "p2", summaryFor: r => r });
  assert.ok(!calls.some(c => c.p.startsWith("programs?")));
  assert.equal(calls.find(c => c.p === "program_ai_messages?id=eq.p2").body.content, "Day A trains the hinge.");
});

test("a change that can't be made, or an AI that fails, still fills in the reply", async () => {
  let h = harness({ reply: "Done", ops: [{ op: "update_exercises", exercises: ["nope"], set: { sets: 2 } }] });
  await mod.runAdjust({ db: h.db, apiKey: "k", row, history: [], request: "x", readOnly: false, pendingId: "p3", summaryFor: r => r });
  assert.match(h.calls.find(c => c.p === "program_ai_messages?id=eq.p3").body.content, /^I couldn't make that change/);
  const calls = [];
  const db = async (p, opts = {}) => { calls.push({ p, ...opts }); return { ok: true, data: null }; };
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Overloaded" } }), { status: 529 });
  await mod.runAdjust({ db, apiKey: "k", row, history: [], request: "x", readOnly: false, pendingId: "p4", summaryFor: r => r });
  assert.match(calls.find(c => c.p === "program_ai_messages?id=eq.p4").body.content, /I couldn't finish that one.*Overloaded/);
});

test("the request and its reply are written in one batch with the same fields (10 Dec)", async () => {
  const sent = [];
  process.env.ANTHROPIC_API_KEY = "k"; process.env.SUPABASE_URL = "https://db.example"; process.env.SUPABASE_ANON_KEY = "anon";
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "c1" }), { status: 200 });
    if (url.includes("/rest/v1/programs")) return new Response(JSON.stringify([row]), { status: 200 });
    if (url.includes("/rest/v1/program_ai_messages") && (opts.method || "GET") === "GET") return new Response("[]", { status: 200 });
    if (url.includes("/rest/v1/program_ai_messages") && opts.method === "POST") {
      const rows = JSON.parse(opts.body);
      sent.push(rows);
      // As PostgREST does: a batch whose rows have different keys is refused.
      const keys = rows.map(r => Object.keys(r).sort().join(","));
      if (new Set(keys).size > 1) return new Response(JSON.stringify({ code: "PGRST102", message: "All object keys must match" }), { status: 400 });
      return new Response(JSON.stringify(rows.map((r, i) => ({ ...r, id: "m" + i, created_at: "2026-12-10" }))), { status: 201 });
    }
    return new Response(new Blob([""]).stream(), { status: 200 });
  };
  const res = { statusCode: 0, body: null, headers: {}, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } };
  await mod.default({ method: "POST", headers: { authorization: "Bearer t" }, body: { programId: row.id, request: "make Monday lighter" } }, res);
  assert.equal(res.statusCode, 202, JSON.stringify(res.body));
  assert.equal(res.body.user.role, "user");
  assert.equal(res.body.pending.changes.pending, true);
});

test("the app sends saved programs to the server and picks the result up anywhere", () => {
  assert.ok(src.includes('if (kept && me && program?.id && !String(program.id).startsWith("plocal")) return sendToServer(text, pics, typed);'));
  assert.ok(src.includes("{authed && <AdjustFollowUp setState={setState} userId={authUserId} />}"));
  assert.ok(src.includes('fetch(apiUrl("/api/adjust")'));
  assert.ok(src.includes("if (!changes || changes.pending) return null;"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.stack}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
