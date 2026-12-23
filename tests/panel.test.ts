import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import type { PluginButtonProps, PluginFrontendContext, PluginSidePanelContext, PluginWidgetOptions } from "learnharness-plugin-api";
import { describeProblem } from "../src/messages.ts";
import { mountPanel, type PanelHost } from "../src/panel.ts";
import { MAX_PENDING, PendingDrawings } from "../src/pending.ts";
import type { PollResult } from "../src/protocol.ts";

// --- Minimal fake DOM (no jsdom in this repo) --------------------------------

class FakeNode {
  readonly tagName: string;
  className = "";
  hidden = false;
  textContent = "";
  src = "";
  alt = "";
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: FakeNode[] = [];
  parent: FakeNode | null = null;

  constructor(tag: string) { this.tagName = tag.toUpperCase(); }

  append(...nodes: FakeNode[]): void {
    for (const child of nodes) {
      child.parent?.children.splice(child.parent.children.indexOf(child), 1);
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...nodes: FakeNode[]): void {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    this.append(...nodes);
  }
  remove(): void {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent = null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "src") this.src = value;
    if (name === "alt") this.alt = value;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === "src") this.src = "";
    if (name === "alt") this.alt = "";
  }
  hasClass(name: string): boolean { return this.className.split(/\s+/).includes(name); }
  /** First element in this subtree (self included) carrying the class token. */
  find(className: string): FakeNode | undefined { return this.findAll(className)[0]; }
  findAll(className: string): FakeNode[] {
    const found: FakeNode[] = [];
    if (this.hasClass(className)) found.push(this);
    for (const child of this.children) found.push(...child.findAll(className));
    return found;
  }
  findTag(tagName: string): FakeNode | undefined {
    if (this.tagName === tagName.toUpperCase()) return this;
    for (const child of this.children) { const hit = child.findTag(tagName); if (hit) return hit; }
    return undefined;
  }
  /** Attached to `root` and neither this node nor any ancestor up to `root` is hidden. */
  shownIn(root: FakeNode): boolean {
    for (let current: FakeNode | null = this; current; current = current.parent) {
      if (current.hidden) return false;
      if (current === root) return true;
    }
    return false;
  }
}

function installFakeDocument(): () => void {
  const scope = globalThis as { document?: unknown };
  const previous = scope.document;
  scope.document = { createElement: (tag: string) => new FakeNode(tag) };
  return () => {
    if (previous === undefined) delete scope.document;
    else scope.document = previous;
  };
}

// --- Fixtures -----------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Minimal PNG header (signature + IHDR): enough for PendingDrawings and the fake poll payloads. */
function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set(PNG_SIGNATURE, 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13); bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width); view.setUint32(20, height);
  bytes[24] = 8; bytes[25] = 6;
  return bytes;
}
const image = (width = 64, height = 48) => ({ width, height, data: Buffer.from(pngBytes(width, height)).toString("base64") });

const QR_IMAGE = "data:image/png;base64,AAAA";
const PREVIEW = { version: 1, mime: "image/jpeg" as const, data: "/9j/4AAQSkZJRg==" };

const hexId = (digit: string) => digit.repeat(32);
let idCounter = 0;
const nextId = () => hexId((++idCounter % 16).toString(16));
const urlFor = (id: string) => `http://192.168.1.2:5555/?s=${id}`;

function opened(id: string, overrides: Record<string, unknown> = {}) {
  return { ok: true, id, url: urlFor(id), localOnly: false, expiresAt: Date.now() + 3_600_000, ...overrides };
}

function poll(overrides: Partial<PollResult> = {}): PollResult {
  return { ok: true, status: "waiting", phoneName: null, images: [], imageCount: 0, previewVersion: 0, preview: null, expiresAt: Date.now() + 3_600_000, ...overrides };
}

type CallRecord = { name: string; input: Record<string, unknown> | undefined };
type ButtonRecord = { slot: FakeNode; props: PluginButtonProps; options: PluginWidgetOptions };

interface Harness {
  root: FakeNode;
  pending: PendingDrawings;
  calls: CallRecord[];
  buttons: ButtonRecord[];
  qrLinks: string[];
  seen: string[];
  /** Deliver one poll result to the session opened most recently (waking a waiting poll, if any). */
  pushPoll(result: PollResult): void;
  closeCount(): number;
  visibleButtons(label?: string): ButtonRecord[];
  unmount(): void;
}

function setup(options: { sessionId?: string; firstOpen?: unknown } = {}): Harness {
  const root = new FakeNode("div");
  const controller = new AbortController();
  const calls: CallRecord[] = [];
  const buttons: ButtonRecord[] = [];
  // session-open runs synchronously during mount, so the first response must be queued beforehand.
  const opens: unknown[] = options.firstOpen === undefined ? [] : [options.firstOpen];
  const qrLinks: string[] = [];
  const seen: string[] = [];
  const pending = new PendingDrawings();

  // Long-poll semantics: a poll waits until a result is pushed for its own session.
  // Waiters left behind by a closed/restarted session are never woken (a promise leak the test process tolerates).
  let latestId = "";
  const pollQueues = new Map<string, PollResult[]>();
  const pollWaiters = new Map<string, Array<(result: PollResult) => void>>();
  function pollFor(id: string): Promise<PollResult> {
    const queued = pollQueues.get(id)?.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise<PollResult>(resolve => {
      const waiters = pollWaiters.get(id) ?? [];
      waiters.push(resolve);
      pollWaiters.set(id, waiters);
    });
  }
  function pushPoll(result: PollResult): void {
    const waiter = pollWaiters.get(latestId)?.shift();
    if (waiter) waiter(result);
    else pollQueues.set(latestId, [...(pollQueues.get(latestId) ?? []), result]);
  }

  const ctx = {
    call(name: string, input?: unknown) {
      calls.push({ name, input: input as Record<string, unknown> | undefined });
      if (name === "session-open") {
        const result = opens.length ? opens.shift() : opened(nextId());
        if ((result as { ok?: boolean }).ok === true) latestId = (result as { id: string }).id;
        return Promise.resolve(result);
      }
      if (name === "session-close") return Promise.resolve({ ok: true });
      if (name === "session-poll") return pollFor(String((input as { id?: unknown } | undefined)?.id));
      return Promise.reject(new Error(`unexpected call ${name}`));
    },
    ui: {
      mountButton(slot: FakeNode, props: PluginButtonProps, widgetOptions: PluginWidgetOptions) {
        const record: ButtonRecord = { slot, props, options: widgetOptions };
        buttons.push(record);
        return { update() {}, dispose() {} };
      },
    },
  } as unknown as PluginFrontendContext;

  const host: PanelHost = {
    ctx,
    pending,
    renderQr(text: string) { qrLinks.push(text); return Promise.resolve(QR_IMAGE); },
    seen(sessionId: string) { seen.push(sessionId); },
  };

  const context: Record<string, unknown> = options.sessionId === undefined
    ? { surface: "app", pathname: "/", signal: controller.signal }
    : { surface: "session", sessionId: options.sessionId, kind: "practice", signal: controller.signal };
  const cleanup = mountPanel(root as unknown as HTMLElement, context as unknown as PluginSidePanelContext, host);

  return {
    root, pending, calls, buttons, qrLinks, seen, pushPoll,
    closeCount: () => calls.filter(call => call.name === "session-close").length,
    visibleButtons(label?: string) {
      return buttons.filter(button => button.slot.shownIn(root) && !button.options.signal.aborted && (label === undefined || button.props.label === label));
    },
    unmount: cleanup,
  };
}

/** Let every pending promise chain in the panel settle (microtasks run before each immediate). */
async function flush(ticks = 8): Promise<void> {
  for (let index = 0; index < ticks; index++) await new Promise(resolve => setImmediate(resolve));
}

async function click(button: ButtonRecord): Promise<void> {
  await button.props.onClick();
  await flush();
}

let restoreDocument: (() => void) | undefined;
beforeEach(() => { restoreDocument = installFakeDocument(); });
afterEach(() => { restoreDocument?.(); restoreDocument = undefined; });

// --- Tests --------------------------------------------------------------------

it("with a session it opens one automatically, shows the QR code, the link and the waiting status", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();

    const open = h.calls.find(call => call.name === "session-open");
    assert.ok(open, "session-open was called");
    assert.equal(h.calls.filter(call => call.name === "session-open").length, 1);
    assert.deepEqual(h.seen, ["chat_a"], "the session is marked as seen on mount");
    assert.equal(h.closeCount(), 0);

    const statusCall = h.calls.find(call => call.name === "session-poll");
    assert.ok(statusCall, "polling started");
    const id = String(statusCall.input?.id);
    assert.match(id, /^[0-9a-f]{32}$/);

    const stage = h.root.find("phone-pen-stage")!;
    assert.equal(stage.dataset.mode, "code");
    assert.equal(h.root.find("phone-pen-code")!.hidden, false);

    const qr = h.root.find("phone-pen-qr")!;
    assert.equal(qr.tagName, "IMG");
    assert.equal(qr.src, QR_IMAGE);
    assert.equal(qr.hidden, false);
    assert.deepEqual(h.qrLinks, [urlFor(id)], "the QR encodes the link returned by session-open");

    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, urlFor(id));
    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Waiting for your phone…");
    assert.equal(h.root.find("phone-pen-alert")!.hidden, true);
    assert.equal(h.root.find("phone-pen-code")!.find("phone-pen-warn")!.hidden, true, "no local-only warning for a LAN link");
  } finally { h.unmount(); }
});

it("a connected poll with a preview shows the phone status and the live preview", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();
    assert.equal(h.root.find("phone-pen-preview-wrap")!.hidden, true, "no preview before the phone sends one");
    h.pushPoll(poll({ status: "connected", phoneName: "iPhone", previewVersion: 1, preview: PREVIEW }));
    await flush();

    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Phone connected");
    const wrap = h.root.find("phone-pen-preview-wrap")!;
    assert.equal(wrap.hidden, false);
    assert.equal(h.root.find("phone-pen-preview")!.src, `data:image/jpeg;base64,${PREVIEW.data}`);
    assert.equal(h.root.find("phone-pen-alert")!.hidden, true);
  } finally { h.unmount(); }
});

it("an inserted drawing goes to the pending drawings, hides the preview and shows a removable tray item", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();
    const drawing = image(640, 480);
    h.pushPoll(poll({ status: "connected", previewVersion: 1, preview: PREVIEW }));
    await flush();
    h.pushPoll(poll({ status: "connected", images: [drawing], imageCount: 1, previewVersion: 1 }));
    await flush();

    assert.equal(h.pending.count("chat_a"), 1);
    const stored = h.pending.list("chat_a")[0]!;
    assert.deepEqual({ width: stored.width, height: stored.height }, { width: 640, height: 480 });
    assert.equal(h.root.find("phone-pen-preview-wrap")!.hidden, true, "the old preview is hidden after Insert");
    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Phone connected");
    assert.equal(h.root.find("phone-pen-alert")!.hidden, true);

    const tray = h.root.find("phone-pen-tray")!;
    assert.equal(tray.hidden, false);
    assert.equal(tray.dataset.count, "1");
    const item = tray.find("phone-pen-drawing")!;
    assert.ok(item, "a tray item is shown");
    const thumb = item.findTag("img")!;
    assert.match(thumb.src, /^blob:/, "the thumbnail uses an object URL");
    assert.equal(thumb.shownIn(h.root), true);

    const remove = h.visibleButtons("Remove");
    assert.equal(remove.length, 1);
    await click(remove[0]!);

    assert.equal(h.pending.count("chat_a"), 0);
    assert.equal(tray.dataset.count, "0");
    assert.equal(tray.find("phone-pen-drawing"), undefined);
    assert.equal(h.visibleButtons("Remove").length, 0);
    assert.ok(h.root.find("phone-pen-panel"), "panel still mounted");

    // Polling keeps going after a removal.
    const pollsBefore = h.calls.filter(call => call.name === "session-poll").length;
    h.pushPoll(poll({ status: "disconnected", imageCount: 1, previewVersion: 1 }));
    await flush();
    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Phone disconnected — waiting for it to come back…");
    assert.ok(h.calls.filter(call => call.name === "session-poll").length > pollsBefore);
  } finally { h.unmount(); }
});

it("a fifth drawing shows the not_queued alert and polling continues", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();
    for (let index = 0; index < 4; index++) h.pending.add("chat_a", pngBytes(20 + index, 20), 20 + index, 20);
    await flush();
    assert.equal(h.root.find("phone-pen-tray")!.dataset.count, "4");

    h.pushPoll(poll({ status: "connected", images: [image(64, 48)], imageCount: 5, previewVersion: 0 }));
    await flush();
    h.pushPoll(poll({ status: "disconnected", imageCount: 5, previewVersion: 0 }));
    await flush();

    assert.equal(h.pending.count("chat_a"), 4, "the fifth drawing is not queued");
    const alert = h.root.find("phone-pen-alert")!;
    assert.equal(alert.hidden, false);
    assert.equal(alert.dataset.code, "not_queued");
    assert.equal(alert.findTag("p")!.textContent, `${MAX_PENDING} drawings are already waiting. Send your answer or remove one first.`, "plain-language message from the pending tray, no raw error");
    assert.equal(h.root.find("phone-pen-tray")!.dataset.count, "4");
    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Phone disconnected — waiting for it to come back…", "polling continued past the failed insert");
    const pollCalls = h.calls.filter(call => call.name === "session-poll");
    assert.equal(pollCalls[pollCalls.length - 1]!.input?.imagesSeen, 5);
  } finally { h.unmount(); }
});

it("New code in the QR view closes the old session and opens a fresh one", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();
    const firstId = String(h.calls.find(call => call.name === "session-poll")!.input?.id);
    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, urlFor(firstId));
    const before = h.calls.length;

    const newCode = h.visibleButtons("New code");
    assert.equal(newCode.length, 1);
    await click(newCode[0]!);

    const fresh = h.calls.slice(before);
    assert.equal(fresh[0]!.name, "session-close");
    assert.equal(fresh[0]!.input?.id, firstId);
    assert.equal(fresh[1]!.name, "session-open");
    assert.equal(fresh.filter(call => call.name === "session-open").length, 1);

    const secondId = String(h.calls.filter(call => call.name === "session-poll").pop()!.input?.id);
    assert.notEqual(secondId, firstId);
    assert.deepEqual(h.qrLinks, [urlFor(firstId), urlFor(secondId)], "the new QR encodes the new link");
    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, urlFor(secondId));
    assert.equal(h.root.find("phone-pen-qr")!.src, QR_IMAGE);
    assert.equal(h.root.find("phone-pen-qr")!.hidden, false);
    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "code");
    assert.equal(h.root.find("phone-pen-status-text")!.textContent, "Waiting for your phone…");
    assert.equal(h.root.find("phone-pen-alert")!.hidden, true);
  } finally { h.unmount(); }
});

it("an ended poll switches to the ended view where New code restarts", async () => {
  const h = setup({ sessionId: "chat_a" });
  try {
    await flush();
    const firstId = String(h.calls.find(call => call.name === "session-poll")!.input?.id);
    h.pushPoll(poll({ status: "ended" }));
    await flush();

    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "ended");
    const ended = h.root.find("phone-pen-ended")!;
    assert.equal(ended.hidden, false);
    assert.equal(ended.shownIn(h.root), true);
    assert.equal(h.root.find("phone-pen-code")!.hidden, true);

    const newCode = h.visibleButtons("New code");
    assert.equal(newCode.length, 1, "exactly the ended-view New code button is visible");
    assert.equal(newCode[0]!.slot.shownIn(ended), true);
    const before = h.calls.length;
    await click(newCode[0]!);

    const fresh = h.calls.slice(before);
    assert.equal(fresh[0]!.name, "session-open", "nothing to close for a session that already ended");
    assert.equal(h.closeCount(), 0);
    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "code");
    assert.equal(h.root.find("phone-pen-ended")!.hidden, true);
    const secondId = String(h.calls.filter(call => call.name === "session-poll").pop()!.input?.id);
    assert.notEqual(secondId, firstId);
    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, urlFor(secondId));
    assert.equal(h.root.find("phone-pen-qr")!.src, QR_IMAGE);
    assert.equal(h.root.find("phone-pen-qr")!.hidden, false);
  } finally { h.unmount(); }
});

it("unmounting closes the active session, removes the panel and stops polling", async () => {
  const h = setup({ sessionId: "chat_a" });
  await flush();
  const id = String(h.calls.find(call => call.name === "session-poll")!.input?.id);
  assert.equal(h.closeCount(), 0);

  h.unmount();
  await flush();

  assert.equal(h.closeCount(), 1);
  const close = h.calls.find(call => call.name === "session-close")!;
  assert.equal(close.input?.id, id);
  assert.equal(h.root.find("phone-pen-panel"), undefined, "panel DOM is removed");

  // No further polls after cleanup, even if results are pushed.
  const pollCalls = h.calls.filter(call => call.name === "session-poll").length;
  h.pushPoll(poll({ status: "connected" }));
  await flush();
  assert.equal(h.calls.filter(call => call.name === "session-poll").length, pollCalls);
  assert.equal(h.closeCount(), 1, "cleanup is idempotent");
});

it("without a session (app surface) nothing opens and the note explains where to draw", async () => {
  const h = setup();
  try {
    await flush();

    assert.equal(h.calls.length, 0, "no backend call on the app surface");
    assert.deepEqual(h.seen, []);
    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "idle");

    const note = h.root.findAll("phone-pen-note").find(node => node.shownIn(h.root) && node.textContent.includes("Open a lesson or a practice session"));
    assert.ok(note, "the lesson/practice note is visible");

    const links = h.root.findAll("phone-pen-qr-link").filter(node => node.shownIn(h.root) && node.textContent !== "");
    assert.equal(links.length, 0, "no QR link content is shown");
    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, "");
    assert.equal(h.root.find("phone-pen-code")!.hidden, true);
    assert.equal(h.root.find("phone-pen-tray")!.hidden, true);
    assert.equal(h.root.find("phone-pen-alert")!.hidden, true);
    assert.equal(h.visibleButtons().length, 0, "no button is visible on the app surface");
    assert.equal(h.visibleButtons("New code").length, 0);
    assert.equal(h.visibleButtons("Show QR code").length, 0, "the Show QR button lives in the idle view, which needs a session");
    assert.equal(h.root.find("phone-pen-ended")!.hidden, true);
  } finally { h.unmount(); }
});

it("a failed session-open shows a plain alert whose Try again button retries", async () => {
  const h = setup({ sessionId: "chat_a", firstOpen: { ok: false, code: "server_failed" } });
  try {
    await flush();

    const problem = describeProblem("server_failed");
    const alert = h.root.find("phone-pen-alert")!;
    assert.equal(alert.hidden, false);
    assert.equal(alert.dataset.code, "server_failed");
    assert.equal(alert.findTag("p")!.textContent, problem.message);
    assert.doesNotMatch(alert.textContent, /server_failed|TypeError|fetch failed/i);
    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "idle");
    assert.equal(h.calls.filter(call => call.name === "session-open").length, 1);
    assert.equal(h.calls.filter(call => call.name === "session-poll").length, 0, "no polling without a session");
    assert.equal(h.closeCount(), 0, "nothing to close");

    const retry = h.visibleButtons("Try again");
    assert.equal(retry.length, 1);
    await click(retry[0]!);

    assert.equal(h.calls.filter(call => call.name === "session-open").length, 2, "Try again retries session-open");
    assert.equal(alert.hidden, true);
    assert.equal(alert.dataset.code, undefined);
    assert.equal(h.root.find("phone-pen-stage")!.dataset.mode, "code");
    const id = String(h.calls.find(call => call.name === "session-poll")!.input?.id);
    assert.equal(h.root.find("phone-pen-qr-link")!.textContent, urlFor(id));
    assert.equal(h.root.find("phone-pen-qr")!.src, QR_IMAGE);
    assert.equal(h.root.find("phone-pen-qr")!.hidden, false);
    assert.equal(h.visibleButtons("Try again").length, 0);
  } finally { h.unmount(); }
});
