// Isaiah, 10 Dec, after Relay: "I can view blocks. I can view weeks. I can
// view individual days, and I can even see the exercises within each day."
// The program grid: phases across the top, Monday to Sunday, four zoom levels,
// on a phone and a computer, and a full screen with the AI beside it.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, [
  { name: "WEEKDAY_ORDER", kind: "const" },
  { name: "PHASE_WEEKS", kind: "const" },
  { name: "MIN_WEEKS_FOR_DELOAD", kind: "const" },
  { name: "MIN_AUTHORED_BLOCK_WEEKS", kind: "const" },
  { name: "DELOAD_DROP", kind: "const" },
  { name: "PHASE_COLORS", kind: "const" },
  { name: "weekdayOfISO", kind: "const" },
  { name: "todayISO", kind: "const" }, { name: "toLocalISO", kind: "const" },
  "programGridModel", "buildProgramPlan", "programHasWeeklyPlan", "dayHasWeeklyPlan", "authoredDeloadWeeks", "weekSetVolume",
  "resolveDayForWeek", "resolveExerciseForWeek", "weekEntryFor", "weekKeys", "resolvedFields",
  "programBlocks", "authoredBlocks", "authoredBlockStarts", "authoredBlocksLookReal", "storedPhasesValid",
  "boardDayOrder", "addDaysISO", "daysBetweenISO", "programRunsOn", "programPastEnd", "programLastDay", "programWeekFor",
]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

// Isaiah's own program, shaped as stored: 16 weeks from Monday 14 Dec, six days.
const isaiah = () => ({
  id: "p", name: "Foundational Strength and Power Program", weeks: 16, started_on: "2026-12-14",
  phases: [
    { name: "Foundation", startWeek: 1, endWeek: 4 }, { name: "Strength", startWeek: 5, endWeek: 8 },
    { name: "Strength-Speed", startWeek: 9, endWeek: 12 }, { name: "Power", startWeek: 13, endWeek: 16 },
  ],
  days: [
    { id: "c", name: "Full Body C", weekday: "Sunday", exercises: [] },
    { id: "a", name: "Full Body A", weekday: "Tuesday", exercises: [] },
    { id: "m", name: "Aerobic Conditioning A", weekday: "Monday", exercises: [] },
    { id: "b", name: "Full Body B", weekday: "Thursday", exercises: [] },
  ],
});

test("columns run Monday to Sunday, rest days included", () => {
  const m = H.programGridModel(isaiah(), "2026-12-10");
  assert.deepEqual(m.columns.map(c => c.weekday), H.WEEKDAY_ORDER);
  assert.deepEqual(m.columns.map(c => c.days.map(d => d.id).join()), ["m", "a", "", "b", "", "", "c"]);
});
test("the coach's named phases become the bands, each with its weeks", () => {
  const m = H.programGridModel(isaiah(), "2026-12-10");
  assert.deepEqual(m.phases.map(p => [p.name, p.startWeek, p.endWeek]),
    [["Foundation", 1, 4], ["Strength", 5, 8], ["Strength-Speed", 9, 12], ["Power", 13, 16]]);
  assert.equal(new Set(m.phases.map(p => p.color)).size, 4);
  assert.equal(m.phaseOf(6).name, "Strength");
});
test("a program with no named phases still gets them, from its length", () => {
  const p = isaiah(); delete p.phases;
  const m = H.programGridModel(p, "2026-12-10");
  assert.deepEqual(m.phases.map(x => x.name), ["Phase 1", "Phase 2", "Phase 3", "Phase 4"]);
  assert.ok(m.deloads.has(4) && m.deloads.has(8) && m.deloads.has(12) && !m.deloads.has(16));
});
test("every day shows its date, counted the way the workout screen counts weeks", () => {
  const m = H.programGridModel(isaiah(), "2026-12-10");
  assert.equal(m.dateOf(1, "Monday"), "2026-12-14");
  assert.equal(m.dateOf(1, "Sunday"), "2026-12-20");
  assert.equal(m.dateOf(16, "Saturday"), "2027-04-03");
  assert.deepEqual(m.weekRange(2), ["2026-12-21", "2026-12-27"]);
  // Rasaam starts on a Tuesday: his Monday in week 1 is the 7th day.
  const r = { ...isaiah(), started_on: "2026-12-15" };
  const mr = H.programGridModel(r, "2026-12-10");
  assert.equal(mr.dateOf(1, "Monday"), "2026-12-21");
  assert.equal(H.programWeekFor(r, mr.dateOf(1, "Monday")), 1);
});
test("a week starts on the day the program started, so dates run in order", () => {
  const m = H.programGridModel({ ...isaiah(), started_on: "2026-12-15" }, "2026-12-10");
  assert.equal(m.columns[0].weekday, "Tuesday");
  assert.equal(m.columns[6].weekday, "Monday");
  const dates = m.columns.map(c => m.dateOf(3, c.weekday));
  assert.deepEqual(dates, [...dates].sort());
  assert.deepEqual(m.days.map(d => d.weekday), ["Tuesday", "Thursday", "Sunday", "Monday"]);
});
test("a new month is marked where it starts", () => {
  const m = H.programGridModel({ ...isaiah(), started_on: "2026-12-15" }, "2026-12-10");
  assert.deepEqual(m.monthOf(1), { iso: "2026-12-15", first: false });
  assert.equal(m.monthOf(2), null);
  assert.deepEqual(m.monthOf(3), { iso: "2027-01-01", first: true });
  assert.deepEqual(m.monthOf(7), { iso: "2027-02-01", first: true });
  assert.ok(src.includes("{monthBanner(w)}") && src.includes("{i === 0 && monthPill(w, d.weekday)}"));
});
test("'This week' only while the program is running", () => {
  assert.equal(H.programGridModel(isaiah(), "2026-12-10").nowWeek, null);
  assert.equal(H.programGridModel(isaiah(), "2027-01-20").nowWeek, 6);
  assert.equal(H.programGridModel(isaiah(), "2027-05-01").nowWeek, null);
});
test("four zoom levels, remembered between visits", () => {
  for (const z of ['{ key: "blocks", label: "Blocks" }', '{ key: "weeks", label: "Weeks" }', '{ key: "days", label: "Days" }', '{ key: "exercises", label: "Exercises" }']) {
    assert.ok(src.includes(z), z);
  }
  assert.ok(src.includes("try { localStorage.setItem(GRID_ZOOM_KEY, v); }"));
});
test("tapping a session opens it in full at that week", () => {
  assert.ok(src.includes('const openIn = (week, dayId = null) => { setZoom("exercises"); setJump({ week, dayId }); };'));
  assert.ok(src.includes('const cell = jump.dayId && root.querySelector(`[data-grid-cell="${jump.week}:${jump.dayId}"]`);'));
  assert.ok(src.includes('weekEl?.scrollIntoView({ block: "start" });'));
  assert.ok(src.includes('if (row) row.scrollLeft += cell.getBoundingClientRect().left - row.getBoundingClientRect().left - 16;'));
});
test("full screen, with the AI docked beside it on a computer", () => {
  assert.ok(src.includes('className="fixed inset-0 z-[48] flex"'));
  assert.ok(src.includes("aside={<AdjustChat state={state} setState={setState} program={program} authorId={authorId} />}"));
  assert.ok(src.includes("if (!open) return focus?.docked ? null : button;"));
});
test("the AI works on the program on screen, templates included", () => {
  assert.ok(src.includes('window.dispatchEvent(new CustomEvent("tb-ai-focus", { detail: { programId: program.id, docked } }))'));
  assert.ok(src.includes('const onScreen = options.find(o => o.program.id === focus?.programId)?.key || null;'));
  assert.ok(src.includes('options.push({ key: "focus", label: "This program", program: p'));
});
test("on a computer the week fits the page, and says when there is more to the side", () => {
  assert.ok(!src.includes('gridTemplateColumns: "minmax(0, 1fr) 360px"'));
  assert.ok(src.includes('const colTemplate = model.columns.map(c => (c.days.length ? `minmax(${busyMin}px, 1fr)` : `${restMin}px`)).join(" ");'));
  assert.ok(src.includes('aria-label={side === "right" ? "More days" : "Earlier days"}'));
  assert.ok(src.includes("<GridScroller>"));
});
test("on a phone, Adjust with AI keeps the program in view", () => {
  assert.ok(src.includes('onClick={() => window.dispatchEvent(new CustomEvent("tb-ai-open"))}>Adjust with AI</Btn>'));
  assert.ok(!src.includes('onClose={() => setOpen(false)} compact />'));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
