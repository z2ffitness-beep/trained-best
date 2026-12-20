// Isaiah, 20 Dec: "I should be able to add images to the chat to make things
// more descriptive and thorough", like a photo of someone's program.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSource } from "./extract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const src = readSource(path.join(root, "src", "App.jsx"));
const core = await import(path.join(root, "api", "_adjust-core.js"));
const adjust = await import(path.join(root, "api", "adjust.js"));
const chat = await import(path.join(root, "api", "chat.js"));
let passed = 0; const tests = []; const test = (n, f) => tests.push([n, f]);
const program = { id: "p", name: "P", weeks: 4, days: [{ id: "d1", name: "Lower", weekday: "Monday", exercises: [] }] };
const pic = { mediaType: "image/jpeg", data: "QUJD" };

test("photos go to the AI ahead of the request, as images", () => {
  const msgs = core.buildAdjustMessages([], program, [], "copy this program", [pic, pic]);
  const last = msgs[msgs.length - 1];
  assert.equal(last.role, "user");
  assert.deepEqual(last.content.slice(0, 2).map(b => b.type), ["image", "image"]);
  assert.deepEqual(last.content[0].source, { type: "base64", media_type: "image/jpeg", data: "QUJD" });
  assert.match(last.content[2].text, /The 2 photos above were sent with this request[\s\S]*Request: copy this program/);
});
test("no photos: the request is plain text as before", () => {
  const msgs = core.buildAdjustMessages([], program, [], "make week 4 a deload");
  assert.equal(typeof msgs[0].content, "string");
});
test("earlier messages say a photo was sent, without the mark", () => {
  const msgs = core.buildAdjustMessages([{ role: "user", text: "copy this" + core.photoMark(1) }, { role: "assistant", text: "Done." }], program, [], "now add a deload");
  assert.equal(msgs[0].content, "copy this\n(A photo was sent with this.)");
});
test("a photo with no words still asks for something", () => {
  assert.equal(core.photoRequestText("", 1), "Use what's in this photo.");
  assert.equal(core.photoRequestText("  ", 3), "Use what's in these photos.");
  assert.equal(core.photoRequestText("copy it", 1), "copy it");
});
test("the server takes up to four real photos and refuses anything else", () => {
  assert.deepEqual(adjust.readPhotos(undefined), []);
  assert.equal(adjust.readPhotos([pic, pic, pic, pic]).length, 4);
  assert.equal(adjust.readPhotos([pic, pic, pic, pic, pic]), null);
  assert.equal(adjust.readPhotos([{ mediaType: "text/html", data: "QUJD" }]), null);
  assert.equal(adjust.readPhotos([{ mediaType: "image/png", data: "<script>" }]), null);
  assert.equal(adjust.readPhotos([{ mediaType: "image/png", data: "A".repeat(chat.MAX_IMAGE_BYTES + 4) }]), null);
});
test("the chat endpoint counts photos apart from the text", () => {
  const size = chat.measureBody({ messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "A".repeat(500000) } }, { type: "text", text: "hi" }] }] });
  assert.equal(size.images, 500000);
  assert.ok(size.text < 1000);
});
test("the photo goes all the way to the AI on the server", async () => {
  let sent = null;
  globalThis.fetch = async (url, opts) => {
    sent = JSON.parse(opts.body);
    const body = `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: JSON.stringify({ reply: "It's a 3-day program.", ops: [] }) } })}\n\n`;
    return new Response(new Blob([body]).stream(), { status: 200 });
  };
  const db = async () => ({ ok: true, status: 200, data: null });
  const row = { id: "11111111-2222-4333-8444-555555555555", name: "P", weeks: 4, phases: null, days: [{ name: "Lower", weekday: "Monday", exercises: [{ name: "Squat", phase: "compound", sets: 3, reps: "5" }] }] };
  await adjust.runAdjust({ db, apiKey: "k", row, history: [], request: "what is this", readOnly: false, pendingId: "x", summaryFor: r => r, images: [pic] });
  const last = sent.messages[sent.messages.length - 1];
  assert.equal(last.content[0].type, "image");
});
test("the chat has a plus button for photos, and pasting a screenshot works too", () => {
  assert.ok(src.includes('aria-label="Add a photo"'));
  assert.ok(src.includes('<input ref={photoInput} type="file" accept="image/*" multiple className="hidden"'));
  assert.ok(src.includes("onPaste={e => {"));
  assert.ok(src.includes("const { user, pending } = await requestAdjustOnServer(program.id, text, pics);"));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; } catch (err) { console.error(`FAIL  ${name}\n      ${err.message}`); process.exitCode = 1; }
}
console.log(`${passed}/${tests.length} passed`);
