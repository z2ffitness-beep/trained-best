// Isaiah, 20 Dec: "I want client programs ready for clients moving over from my
// other app, assigned whenever they join." Migration 026 (approved).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const sql = fs.readFileSync(path.join(here, "..", "supabase", "migrations", "026_ready_programs.sql"), "utf8");
const H = await load(APP, ["readyProgramPrompt"]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("the table: row level security on, only the coach sees their rows", () => {
  assert.ok(sql.includes("alter table public.ready_programs enable row level security;"));
  assert.equal((sql.match(/coach_id = auth\.uid\(\)/g) || []).length >= 5, true);
  assert.ok(!/drop |alter table public\.(?!ready_programs)/i.test(sql), "nothing existing is changed");
});
test("signup claims by the coach's code and the email, once, and tells the coach", () => {
  assert.ok(sql.includes("security definer"));
  assert.ok(sql.includes("lower(trim(client_email)) = lower(trim(v_email))"));
  assert.ok(sql.includes("where coach_id = v_coach"));
  assert.ok(sql.includes("status = 'waiting'"));
  assert.ok(sql.includes("set status = 'given'"));
  assert.ok(sql.includes("update public.profiles set active_program_id = v_new"));
  assert.ok(sql.includes("'client_joined'"));
  assert.ok(sql.includes("grant execute on function public.claim_ready_program() to authenticated;"));
});
test("a new client gets the ready program instead of an AI build", () => {
  const i = src.indexOf("const readyId = await claimReadyProgram();");
  const j = src.indexOf("await buildFirstProgram(userId, data);\n        setGeneratingProgram(false);\n        setView(\"athlete-dashboard\");\n      } else {");
  assert.ok(i > 0 && j > i, "the claim comes before the build");
  assert.ok(src.includes("if (readyId && await loadProgramAsActive(readyId, setState)) {"));
});
test("the coach gets programs ready, and can give one from a new client's page", () => {
  assert.ok(src.includes("<ReadyProgramsSection state={state} setState={setState} myUserId={myUserId} createTemplate={createProgram}"));
  assert.ok(src.includes("<ReadyProgramOffer state={state} setState={setState} athlete={athlete} myUserId={myUserId} />"));
  assert.ok(src.includes("Get a program ready for a client"));
});
test("what the coach knows becomes the AI's first request, ready to send", () => {
  assert.equal(H.readyProgramPrompt("Rasaam Hooshmand", " MMA, fights in March "),
    "Build Rasaam's full program from scratch, replacing this empty one. What I know about them: MMA, fights in March");
  assert.ok(src.includes("PENDING_AI_SEED = { programId: row.template_id, text: readyProgramPrompt(row.client_name, note) };"));
  assert.ok(src.includes("if (PENDING_AI_SEED && PENDING_AI_SEED.programId === program?.id) {"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
