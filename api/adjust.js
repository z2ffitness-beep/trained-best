// Adjust with AI, done on the server (Isaiah, 10 Dec: "it has to work no
// matter what. If I put in the request, the change needs to be made under all
// circumstances"). The phone used to ask the AI, apply the change and save it
// itself, so closing the chat or the app mid-request lost it.
//
// Now the phone sends the request here and can go. This answers at once with
// the two chat rows it wrote (the request, and a "working on it" reply), then
// carries on after answering (waitUntil): asks the AI, applies the change with
// the app's own functions (api/_adjust-core.js, generated from App.jsx), saves
// the program, tells the client, and fills in the reply. The phone shows the
// result when it next looks, open or not when it finished.
//
// Every read and write goes through Supabase as the signed-in person, so row
// level security decides what they may change, exactly as in the app.
import { waitUntil } from "@vercel/functions";
import { FALLBACK_MODEL, MAX_BODY_BYTES, MAX_IMAGE_BYTES, rateLimited, getUser, applyCors } from "./chat.js";
import {
  applyAdjustOps, validateAdjustedProgram, adjustDiff, buildAdjustMessages,
  ADJUST_SYSTEM, ADJUST_READ_ONLY, claimsAChange, parseAIJson,
  buildDaysWithExerciseIds, denormalizeDays, MODEL_PROGRAM,
  photoMark, photoRequestText, MAX_CHAT_PHOTOS,
} from "./_adjust-core.js";

// Photos sent with a request (20 Dec): up to four JPEG, PNG, WebP or GIF
// images, base64. Returns null when they aren't acceptable.
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export function readPhotos(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > MAX_CHAT_PHOTOS) return null;
  let total = 0;
  const out = [];
  for (const p of list) {
    const mediaType = String(p?.mediaType || "");
    const data = typeof p?.data === "string" ? p.data : "";
    if (!PHOTO_TYPES.has(mediaType) || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    total += data.length;
    out.push({ mediaType, data });
  }
  return total > MAX_IMAGE_BYTES ? null : out;
}

export const config = { maxDuration: 300 };
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE = "program_ai_messages";
export const WORKING_TEXT = "Working on it. You can close this; the change is made either way.";

function rest(token) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return async (path, { method = "GET", body, prefer } = {}) => {
    const r = await fetch(`${url}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json",
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  };
}

// The AI's whole reply, streamed (a long rebuild takes minutes, and a silent
// connection gets cut).
async function askAI({ apiKey, system, messages, model }) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 20000, system, messages, stream: true }),
  });
  if (!response.ok) {
    let msg = `The AI service answered ${response.status}.`;
    try { msg = (await response.json())?.error?.message || msg; } catch { /* not JSON */ }
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";
    for (const frame of frames) {
      const line = frame.split("\n").find(l => l.startsWith("data:"));
      if (!line) continue;
      let evt;
      try { evt = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") text += evt.delta.text;
      else if (evt.type === "error") throw new Error(evt.error?.message || "The AI stopped partway through.");
    }
  }
  return text;
}

async function askWithRetry(opts) {
  try { return await askAI({ ...opts, model: MODEL_PROGRAM }); }
  catch (first) {
    // The model name not recognised: the fallback. Anything else: once more
    // after a breath (a busy service, a blip).
    await new Promise(r => setTimeout(r, first.status === 404 ? 0 : 2500));
    return askAI({ ...opts, model: first.status === 404 ? FALLBACK_MODEL : MODEL_PROGRAM });
  }
}

// The whole job, after the phone has its answer. Always ends by filling in the
// "working on it" row, with the result or with what went wrong.
export async function runAdjust({ db, apiKey, row, history, request, readOnly, pendingId, summaryFor, images = [] }) {
  const finish = (content, changes = null) =>
    db(`${TABLE}?id=eq.${pendingId}`, { method: "PATCH", body: { content, changes } });
  try {
    const { days, newExercises: lib } = buildDaysWithExerciseIds(row.days, { exercises: [] });
    const before = {
      id: row.id, name: row.name, weeks: row.weeks, phases: row.phases || null,
      startedOn: row.started_on || null, days,
    };
    const raw = await askWithRetry({
      apiKey,
      system: readOnly ? ADJUST_SYSTEM + ADJUST_READ_ONLY : ADJUST_SYSTEM,
      messages: buildAdjustMessages(history, before, lib, request, images),
    });
    let parsed;
    try { parsed = parseAIJson(raw); }
    catch { parsed = { reply: String(raw || "").replace(/```[a-z]*|```/g, "").trim().slice(0, 1500), ops: [] }; }
    const ops = !readOnly && Array.isArray(parsed?.ops) ? parsed.ops : [];
    let reply = String(parsed?.reply || "").trim() || (ops.length ? "Done." : "Can you say a bit more about what to change?");
    if (!ops.length && !readOnly && claimsAChange(reply)) {
      reply += "\n\nNothing was actually changed. Check the program and say what to change again.";
    }
    if (!ops.length) return finish(reply);

    let result;
    try {
      result = applyAdjustOps(before, ops, { exercises: lib });
      const problem = validateAdjustedProgram(result.program, [...lib, ...result.newExercises]);
      if (problem) throw new Error(problem);
    } catch (err) {
      return finish(`I couldn't make that change, so nothing was changed. ${err.message}`);
    }
    const all = [...lib, ...result.newExercises];
    const diff = adjustDiff(before, result.program, all);
    const after = result.program;
    const patch = {
      days: denormalizeDays(after.days, { exercises: all }),
      weeks: after.weeks, name: after.name, phases: after.phases || null,
      ...(after.startedOn ? { started_on: after.startedOn } : {}),
    };
    const saved = await db(`programs?id=eq.${row.id}`, { method: "PATCH", body: patch, prefer: "return=representation" });
    if (!saved.ok || !Array.isArray(saved.data) || !saved.data.length) {
      return finish("The change didn't save, so nothing was changed. Say \"try again\".");
    }
    await db("rpc/notify_athlete_program_changed", {
      method: "POST", body: { p_program_id: row.id, p_summary: summaryFor(reply) },
    }).catch(() => {});
    return finish(reply, {
      rows: diff.rows, other: diff.other, workouts: diff.workouts, undone: false,
      before: { name: before.name, weeks: before.weeks, phases: before.phases, startedOn: before.startedOn, days: row.days },
    });
  } catch (err) {
    return finish(`I couldn't finish that one, so nothing was changed. Say "try again" and I'll redo it. (${String(err?.message || "unknown").slice(0, 160)})`);
  }
}

export default async function handler(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "ANTHROPIC_API_KEY not configured" });

  const user = await getUser(req);
  if (user?.misconfigured) return res.status(500).json({ error: "AI is misconfigured on the server." });
  if (!user) return res.status(401).json({ error: "Sign in to use AI features." });
  if (rateLimited(user.id)) return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });

  const body = req.body || {};
  if (JSON.stringify({ ...body, images: undefined }).length > MAX_BODY_BYTES) return res.status(413).json({ error: "Request too large." });
  const images = readPhotos(body.images);
  if (!images) return res.status(413).json({ error: `Send up to ${MAX_CHAT_PHOTOS} photos at a time, and smaller ones.` });
  const programId = String(body.programId || "");
  const typed = String(body.request || "").trim().slice(0, 6000);
  const request = images.length ? photoRequestText(typed, images.length) : typed;
  if (!UUID_RE.test(programId)) return res.status(400).json({ error: "Which program?" });
  if (!request) return res.status(400).json({ error: "Say what to change." });

  const db = rest(req.headers.authorization.slice(7));
  const got = await db(`programs?id=eq.${programId}&select=id,name,weeks,phases,days,started_on,athlete_id,coach_id`);
  const row = Array.isArray(got.data) ? got.data[0] : null;
  if (!row) return res.status(404).json({ error: "That program isn't yours to change." });
  // A client following their coach's program can ask about it, not change it.
  const readOnly = row.athlete_id === user.id && !!row.coach_id && row.coach_id !== user.id;

  const hist = await db(`${TABLE}?program_id=eq.${programId}&order=created_at.desc&limit=12&select=role,content,changes`);
  const history = (Array.isArray(hist.data) ? hist.data : []).reverse()
    .filter(m => !m.changes?.pending)
    .map(m => ({ role: m.role, text: m.content }));

  const made = await db(TABLE, {
    method: "POST", prefer: "return=representation",
    // Both rows carry the same fields: the database's web layer refuses a
    // batch whose rows differ ("All object keys must match"), which stopped
    // every request on 10 Dec before it reached the AI.
    body: [
      { program_id: programId, author_id: user.id, role: "user", content: request + photoMark(images.length), changes: null },
      { program_id: programId, author_id: user.id, role: "assistant", content: WORKING_TEXT, changes: { pending: true, startedAt: new Date().toISOString() } },
    ],
  });
  if (!made.ok || !Array.isArray(made.data) || made.data.length < 2) {
    const why = (made.data && (made.data.message || made.data.hint)) || `status ${made.status}`;
    console.error("adjust: couldn't write the chat rows:", why);
    return res.status(500).json({ error: `Couldn't start that (${String(why).slice(0, 120)}). Try again.` });
  }
  const [userRow, pendingRow] = made.data[0].role === "user" ? made.data : [made.data[1], made.data[0]];

  waitUntil(runAdjust({
    db, apiKey, row, history, request, readOnly, pendingId: pendingRow.id, images,
    summaryFor: (reply) => reply.slice(0, 140),
  }));
  return res.status(202).json({ user: userRow, pending: pendingRow });
}
