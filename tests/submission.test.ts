import assert from "node:assert/strict";
import { it } from "node:test";
import type { PluginSubmission, PluginSubmissionContext, PluginSubmissionTarget } from "learnharness-plugin-api";
import { createInterceptor } from "../src/interceptor.ts";
import { PendingDrawings } from "../src/pending.ts";
import { appendDrawings, type DrawingImage } from "../src/submission.ts";

const existing = { type: "image" as const, mimeType: "image/png", data: "existing" };
const first: DrawingImage = { type: "image", mimeType: "image/png", data: "first" };
const second: DrawingImage = { type: "image", mimeType: "image/png", data: "second" };
const content = { text: "  exact learner text  ", images: [existing] };
const inputs: PluginSubmission[] = [
  { type: "text", content }, { type: "thinking", content },
  { type: "answer", answer: { values: ["stable-b"], confidence: 30, images: [existing] }, thinking: content, readingThinking: content },
  { type: "plugin-question-answer", answer: { nested: [false, 0, ""] }, answerImages: [existing], thinking: content, readingThinking: content },
  { type: "plugin-problem-submission", submission: 0, submissionImages: [existing], thinking: content },
];

function check(input: PluginSubmission, result: PluginSubmission, added: DrawingImage[]): void {
  assert.notEqual(result, input); assert.equal(result.type, input.type);
  if (result.type === "text" || result.type === "thinking") {
    assert.equal(result.content.text, content.text); assert.deepEqual(result.content.images, [existing, ...added]);
  } else if (result.type === "answer") {
    assert.deepEqual(result.answer.values, ["stable-b"]); assert.equal(result.answer.confidence, 30);
    assert.deepEqual(result.answer.images, [existing, ...added]);
    assert.equal(result.thinking, content); assert.equal(result.readingThinking, content);
  } else if (result.type === "plugin-question-answer") {
    assert.deepEqual(result.answer, { nested: [false, 0, ""] }); assert.deepEqual(result.answerImages, [existing, ...added]);
    assert.equal(result.thinking, content); assert.equal(result.readingThinking, content);
  } else {
    assert.equal(result.submission, 0); assert.deepEqual(result.submissionImages, [existing, ...added]); assert.equal(result.thinking, content);
  }
}

for (const input of inputs) it(`appends drawings to a ${input.type} submission and leaves the learner's own values alone`, () => {
  const before = JSON.stringify(input), result = appendDrawings(input, [first, second]);
  assert.equal(JSON.stringify(input), before, "the input is not mutated");
  check(input, result, [first, second]);
  assert.equal(appendDrawings(input, []), input, "nothing waiting means nothing changes");
});

// --- The interceptor as the host calls it --------------------------------
const PNG = (fill: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, fill, fill, fill]);
const target = (type: PluginSubmission["type"], sessionId = "chat_a", mode = "text"): PluginSubmissionTarget =>
  ({ type, sessionId, sessionKind: "teaching", surfaceTarget: {}, channels: [], question: { mode }, problem: {} }) as unknown as PluginSubmissionTarget;
function attempt(type: PluginSubmission["type"], sessionId = "chat_a") {
  const accepted: (() => void | Promise<void>)[] = [], controller = new AbortController();
  const context = { ...target(type, sessionId), messages: [], signal: controller.signal,
    onAccepted(callback: () => void | Promise<void>) { accepted.push(callback); } } as unknown as PluginSubmissionContext;
  return { context, controller, accept() { for (const callback of accepted) void callback(); }, registered: () => accepted.length };
}

for (const input of inputs) it(`attaches a waiting drawing to the next ${input.type} submission and clears it only on acceptance`, async () => {
  const pending = new PendingDrawings(), interceptor = createInterceptor(pending);
  const drawing = pending.add("chat_a", PNG(1), 40, 30);
  const first = attempt(input.type), result = await interceptor.intercept(input, first.context);
  assert.ok(result); check(input, result, [drawing.image]);
  assert.equal(pending.count("chat_a"), 1, "preparing a submission does not clear the drawing");
  // A refused or failed attempt never fires onAccepted: the same drawing goes with the retry.
  const retry = attempt(input.type); check(input, (await interceptor.intercept(input, retry.context))!, [drawing.image]);
  retry.accept();
  assert.equal(pending.count("chat_a"), 0);
  assert.equal(await interceptor.intercept(input, attempt(input.type).context), undefined, "afterwards submissions pass through untouched");
});

it("only reports readiness where a drawing alone is a valid submission", () => {
  const pending = new PendingDrawings(), interceptor = createInterceptor(pending);
  for (const type of ["text", "thinking", "answer"] as const) assert.equal(interceptor.hasPendingInput!(target(type)), false, "nothing waiting");
  pending.add("chat_a", PNG(1), 40, 30);
  assert.equal(interceptor.hasPendingInput!(target("text")), true);
  assert.equal(interceptor.hasPendingInput!(target("thinking")), true);
  assert.equal(interceptor.hasPendingInput!(target("answer", "chat_a", "text")), true);
  assert.equal(interceptor.hasPendingInput!(target("answer", "chat_a", "single-select")), false, "a selection is still required");
  assert.equal(interceptor.hasPendingInput!(target("plugin-question-answer")), false);
  assert.equal(interceptor.hasPendingInput!(target("plugin-problem-submission")), false);
  assert.equal(interceptor.hasPendingInput!(target("text", "chat_b")), false, "drawings belong to the session they were made in");
});

it("keeps sessions apart and leaves drawings inserted during an attempt for the next one", async () => {
  const pending = new PendingDrawings(), interceptor = createInterceptor(pending);
  const a = pending.add("chat_a", PNG(1), 40, 30); pending.add("chat_b", PNG(2), 40, 30);
  const text: PluginSubmission = { type: "text", content: { text: "hello", images: [] } };
  const run = attempt("text", "chat_a"), result = await interceptor.intercept(text, run.context);
  assert.deepEqual(result && result.type === "text" ? result.content.images : null, [a.image]);
  const late = pending.add("chat_a", PNG(3), 40, 30);
  run.accept();
  assert.deepEqual(pending.list("chat_a").map(drawing => drawing.id), [late.id]);
  assert.equal(pending.count("chat_b"), 1);
});

it("does not prepare a cancelled attempt and ignores acceptance after the plugin is disabled", async () => {
  const pending = new PendingDrawings();
  let live = true;
  const interceptor = createInterceptor(pending, () => live);
  pending.add("chat_a", PNG(1), 40, 30);
  const text: PluginSubmission = { type: "text", content: { text: "", images: [] } };
  const cancelled = attempt("text"); cancelled.controller.abort(new Error("cancelled"));
  assert.throws(() => interceptor.intercept(text, cancelled.context), /cancelled/);
  assert.equal(cancelled.registered(), 0);
  const run = attempt("text"); await interceptor.intercept(text, run.context);
  live = false; run.accept();
  assert.equal(pending.count("chat_a"), 1);
});
