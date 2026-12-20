// Isaiah, 19 Dec: a short YouTube demo on every exercise, found for him, and
// checked by him with Keep or Swap. Migration 025 holds them.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load, readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..", "src", "App.jsx");
const src = readSource(APP);
const H = await load(APP, [
  { name: "EXERCISE_VIDEOS", kind: "const" },
  { name: "youtubeThumb", kind: "const" },
  "normalizeExerciseName", "exerciseVideo", "parseYouTubeLink", "youtubeEmbedUrl",
]);
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);

test("any kind of YouTube link gives the video and its start time", () => {
  assert.deepEqual(H.parseYouTubeLink("https://www.youtube.com/watch?v=meJSJEG_sT0"), { id: "meJSJEG_sT0", start: 0 });
  assert.deepEqual(H.parseYouTubeLink("https://youtu.be/meJSJEG_sT0?t=45"), { id: "meJSJEG_sT0", start: 45 });
  assert.deepEqual(H.parseYouTubeLink("https://www.youtube.com/shorts/lRYBbchqxtI"), { id: "lRYBbchqxtI", start: 0 });
  assert.deepEqual(H.parseYouTubeLink("https://www.youtube.com/watch?v=meJSJEG_sT0&t=1m15s"), { id: "meJSJEG_sT0", start: 75 });
  assert.deepEqual(H.parseYouTubeLink("https://www.youtube.com/embed/meJSJEG_sT0?start=30"), { id: "meJSJEG_sT0", start: 30 });
  assert.equal(H.parseYouTubeLink("https://vimeo.com/123"), null);
  assert.equal(H.parseYouTubeLink(""), null);
});
test("an exercise finds its video by name, plural or not", () => {
  H.EXERCISE_VIDEOS["bird dog"] = { youtube_id: "AAAAAAAAAAA" };
  H.EXERCISE_VIDEOS["pogo jumps"] = { youtube_id: "BBBBBBBBBBB" };
  assert.equal(H.exerciseVideo("Bird Dogs").youtube_id, "AAAAAAAAAAA");
  assert.equal(H.exerciseVideo("Bird Dog (banded)").youtube_id, "AAAAAAAAAAA");
  assert.equal(H.exerciseVideo("Pogo Jump").youtube_id, "BBBBBBBBBBB");
  assert.equal(H.exerciseVideo("Back Squat"), null);
});
test("it plays through YouTube's own player, muted, looping, from the start time", () => {
  const u = H.youtubeEmbedUrl({ youtube_id: "meJSJEG_sT0", start_s: 12, end_s: 40 });
  assert.ok(u.startsWith("https://www.youtube-nocookie.com/embed/meJSJEG_sT0?"));
  for (const p of ["mute=1", "loop=1", "playlist=meJSJEG_sT0", "start=12", "end=40", "playsinline=1"]) assert.ok(u.includes(p), p);
});
test("loaded at sign-in with the photos, shown in the workout and in lists", () => {
  assert.ok(src.includes("await Promise.all([loadExercisePhotos(), loadExerciseVideos()])"));
  assert.ok(src.includes('<ExerciseVideo video={exerciseVideo(ex.name)} poster={exerciseImage(ex.name)} label="Watch demo" />'));
  assert.ok(src.includes("const img = exerciseThumb(name);"));
});
test("coaches keep or swap each video, from a list of them all", () => {
  assert.ok(src.includes('"coach-exercise-videos": <ExerciseVideosPage'));
  assert.ok(src.includes("Keep video") && src.includes('"Swap video"'));
});
test("overcoming isometrics are in the exercise library", () => {
  for (const n of ["Overcoming Isometric Squat", "Overcoming Isometric Bench Press", "Isometric Mid-Thigh Pull", "Overcoming Isometric Deadlift", "Overcoming Isometric Overhead Press", "Overcoming Isometric Row", "Overcoming Isometric Pull-Up"]) {
    assert.ok(src.includes(`name: "${n}", phase:`), n);
  }
  for (const n of ["Ab Wheel Rollout", "Neck Harness Extension", "Hang Power Clean", "Sprawl", "Turkish Get-Up"]) assert.ok(src.includes(`name: "${n}", phase:`), n);
  const ids = [...src.matchAll(/\{ id: "(e\d+)", name:/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, "exercise ids are unique");
});
test("the table: one row per exercise, row level security on, coaches write", () => {
  const sql = fs.readFileSync(path.join(here, "..", "supabase", "migrations", "025_exercise_videos.sql"), "utf8");
  assert.ok(sql.includes("enable row level security"));
  assert.ok(sql.includes("name_key     text primary key"));
  assert.ok((sql.match(/p\.role = 'coach'/g) || []).length === 3);
  assert.ok(!/drop |alter table public\.(?!exercise_videos)/i.test(sql));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
