import assert from "node:assert/strict";
import { it } from "node:test";
import { MAX_PENDING, MAX_PNG_BYTES, PendingDrawings, toBase64 } from "../src/pending.ts";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (...rest: number[]) => Uint8Array.from([...SIGNATURE, ...rest]);

it("encodes bytes as base64, including large images", () => {
  assert.equal(toBase64(Uint8Array.from([0, 255, 16, 128])), Buffer.from([0, 255, 16, 128]).toString("base64"));
  const large = Uint8Array.from({ length: 200_001 }, (_, index) => (index * 31) % 256);
  assert.equal(toBase64(large), Buffer.from(large).toString("base64"));
});

it("stores a drawing as a native PNG image block and tells listeners", () => {
  let hostNotified = 0, listenerNotified = 0;
  const pending = new PendingDrawings(() => { hostNotified++; });
  const off = pending.subscribe(() => { listenerNotified++; });
  const source = png(1, 2, 3), drawing = pending.add("chat_a", source, 640, 480);
  assert.deepEqual(drawing.image, { type: "image", mimeType: "image/png", data: Buffer.from(source).toString("base64") });
  assert.equal(drawing.width, 640); assert.equal(drawing.height, 480);
  source[8] = 99;
  assert.equal(drawing.png[8], 1, "the stored bytes are a copy");
  assert.deepEqual(pending.list("chat_a"), [drawing]); assert.equal(pending.count("chat_b"), 0);
  assert.equal(hostNotified, 1); assert.equal(listenerNotified, 1);
  off(); pending.remove("chat_a", drawing.id);
  assert.equal(hostNotified, 2); assert.equal(listenerNotified, 1); assert.equal(pending.count("chat_a"), 0);
});

it("refuses what is not a PNG, what is too large, and a fifth drawing", () => {
  let notified = 0;
  const pending = new PendingDrawings(() => { notified++; });
  for (const bad of [new Uint8Array(), Uint8Array.from([1, 2, 3]), Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0]), "png" as unknown as Uint8Array])
    assert.throws(() => pending.add("chat_a", bad, 1, 1), /PNG/);
  const huge = new Uint8Array(MAX_PNG_BYTES + 1); huge.set(SIGNATURE);
  assert.throws(() => pending.add("chat_a", huge, 1, 1), /too large/);
  assert.equal(notified, 0);
  for (let index = 0; index < MAX_PENDING; index++) pending.add("chat_a", png(index), 1, 1);
  assert.throws(() => pending.add("chat_a", png(9), 1, 1), /already waiting/);
  assert.equal(pending.count("chat_a"), MAX_PENDING);
  pending.add("chat_b", png(9), 1, 1);
});

it("removes one drawing by its id and reports whether anything changed", () => {
  const pending = new PendingDrawings();
  const a = pending.add("chat_a", png(1), 1, 1), b = pending.add("chat_a", png(2), 1, 1);
  assert.equal(pending.remove("chat_a", 999), false); assert.equal(pending.remove("chat_b", a.id), false);
  assert.equal(pending.remove("chat_a", a.id), true);
  assert.deepEqual(pending.list("chat_a"), [b]);
});

it("acceptance clears exactly what was captured, once", () => {
  let notified = 0;
  const pending = new PendingDrawings(() => { notified++; });
  const a = pending.add("chat_a", png(1), 1, 1), captured = pending.capture("chat_a");
  assert.deepEqual(captured, { sessionId: "chat_a", ids: [a.id], images: [a.image] });
  const b = pending.add("chat_a", png(2), 1, 1);
  notified = 0;
  pending.accepted(captured); assert.deepEqual(pending.list("chat_a"), [b]); assert.equal(notified, 1);
  pending.accepted(captured); assert.equal(notified, 1, "a repeated acknowledgment changes nothing");
  assert.deepEqual(pending.capture("chat_none"), { sessionId: "chat_none", ids: [], images: [] });
});
