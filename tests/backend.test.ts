import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import type { PluginBackendContext } from "learnharness-plugin-api";
import { activate } from "../src/backend.ts";
import { PHONE_PAGE_HTML } from "../src/phone-page.ts";
import { png } from "./phone-server.test.ts";

function fixture(options: { withPage?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "phone-pen-backend-"));
  const directory = path.join(root, "data"), distDirectory = path.join(root, "dist");
  fs.mkdirSync(distDirectory, { recursive: true });
  if (options.withPage !== false) { fs.mkdirSync(path.join(distDirectory, "assets"), { recursive: true }); fs.writeFileSync(path.join(distDirectory, "assets", "phone.html"), PHONE_PAGE_HTML); }
  const controller = new AbortController();
  const handlers = new Map<string, (input: unknown) => unknown>();
  const ctx = {
    directory: distDirectory, dataDirectory: directory, signal: controller.signal,
    handle(name: string, handler: (input: unknown) => unknown) { handlers.set(name, handler); return () => { handlers.delete(name); }; },
  } as unknown as PluginBackendContext;
  const call = (name: string, input?: unknown) => handlers.get(name)!(input);
  let off: (() => void) | undefined;
  return {
    directory, distDirectory, handlers, call,
    start() { off = activate(ctx); }, stop() { off?.(); },
    close() { off?.(); fs.rmSync(root, { recursive: true, force: true }); },
  };
}

it("opens a local session with a QR link, delivers a drawing and closes it", async () => {
  const f = fixture(); try {
    f.start();
    const opened = await f.call("session-open") as { ok: true; id: string; url: string; localOnly: boolean; expiresAt: number };
    assert.equal(opened.ok, true);
    assert.match(opened.id, /^[0-9a-f]{32}$/);
    assert.match(opened.url, /^http:\/\/[^/]+\/\?s=[0-9a-f]{32}$/);
    assert.ok(opened.url.endsWith(`?s=${opened.id}`));
    const origin = `http://127.0.0.1:${new URL(opened.url).port}`;

    assert.equal((await fetch(`${origin}/`)).status, 200);
    const api = `${origin}/api/session/${opened.id}`;
    assert.equal((await fetch(`${api}/hello`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "iPhone" }) })).status, 200);
    assert.equal((await fetch(`${api}/image`, { method: "POST", body: new Uint8Array(png(1600, 1200)) })).status, 200);

    const polled = await f.call("session-poll", { id: opened.id, imagesSeen: 0, previewVersion: 0, wait: 0 }) as { status: string; phoneName: string; images: unknown[] };
    assert.equal(polled.status, "connected");
    assert.equal(polled.phoneName, "iPhone");
    assert.equal(polled.images.length, 1);

    f.call("session-close", { id: opened.id });
    const ended = await f.call("session-poll", { id: opened.id, imagesSeen: 0, previewVersion: 0, wait: 0 }) as { status: string };
    assert.equal(ended.status, "ended");
    assert.equal(fs.existsSync(f.directory), false, "Phone Pen writes no files");
  } finally { f.close(); }
});

it("reports a missing phone page and refuses malformed requests", async () => {
  const missing = fixture({ withPage: false }); try {
    missing.start();
    assert.deepEqual(await missing.call("session-open"), { ok: false, code: "page_missing" });
  } finally { missing.close(); }

  const f = fixture(); try {
    f.start();
    await assert.rejects(async () => f.call("session-poll", null), /Expected a poll request/);
    await assert.rejects(async () => f.call("session-poll", { id: "short" }), /valid session id/);
    await assert.rejects(async () => f.call("session-close", { id: "../etc" }), /valid session id/);
    const idle = await f.call("session-poll", { id: "c".repeat(32), imagesSeen: -5, previewVersion: 0, wait: 0 }) as { status: string };
    assert.equal(idle.status, "ended");
  } finally { f.close(); }
});

it("stops the server and refuses calls once disabled", async () => {
  const f = fixture(); try {
    f.start();
    const opened = await f.call("session-open") as { id: string; url: string };
    const port = new URL(opened.url).port;
    f.stop();
    assert.throws(() => f.call("session-open"), /no longer registered|not a function/);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/?s=${opened.id}`));
  } finally { f.close(); }
});
