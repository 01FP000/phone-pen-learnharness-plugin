import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { orderedLanAddresses } from "../src/lan.ts";
import { PHONE_PAGE_HTML } from "../src/phone-page.ts";
import { PhoneServer } from "../src/phone-server.ts";

function serverWithPage(withPage = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phone-pen-server-"));
  if (withPage) { fs.mkdirSync(path.join(dir, "assets"), { recursive: true }); fs.writeFileSync(path.join(dir, "assets", "phone.html"), PHONE_PAGE_HTML); }
  return { dir, server: new PhoneServer(dir) };
}

/** Minimal PNG header (signature + IHDR): enough to carry width and height. */
export function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8); bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20);
  bytes[24] = 8; bytes[25] = 6;
  return bytes;
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

it("LAN address selection prefers the real Wi-Fi adapter over virtual switches and link-local addresses", () => {
  const fake = {
    "vEthernet (Default Switch)": [{ address: "172.17.208.1", family: "IPv4", internal: false }],
    "Connessione alla rete locale (LAN)* 2": [{ address: "169.254.234.47", family: "IPv4", internal: false }],
    "Connessione di rete Bluetooth": [{ address: "169.254.13.198", family: "IPv4", internal: false }],
    "Wi-Fi": [{ address: "192.168.1.2", family: "IPv4", internal: false }, { address: "fe80::1", family: "IPv6", internal: false }],
    "Loopback Pseudo-Interface 1": [{ address: "127.0.0.1", family: "IPv4", internal: true }],
  } as unknown as ReturnType<typeof import("node:os").networkInterfaces>;
  assert.deepEqual(orderedLanAddresses(fake), ["192.168.1.2", "172.17.208.1"]);
});

it("the phone page is plain text with no external resources", () => {
  const source = fs.readFileSync(new URL("../src/phone-page.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const marker = "export const PHONE_PAGE_HTML = `";
  const start = source.indexOf(marker), end = source.indexOf("\n`;", start);
  assert.ok(start >= 0 && end > start, "page literal not found");
  assert.equal(source.slice(start + marker.length, end + 1), PHONE_PAGE_HTML);
  assert.equal(PHONE_PAGE_HTML.includes("`"), false);
  assert.equal(PHONE_PAGE_HTML.includes("${"), false);
  assert.equal(PHONE_PAGE_HTML.includes("\\"), false);
  assert.doesNotMatch(PHONE_PAGE_HTML, /https?:\/\//);
  assert.doesNotMatch(PHONE_PAGE_HTML, /<script[^>]+\bsrc\s*=|<link\b|<img\b|<iframe\b/i);
  // Every element the page script looks up by id exists exactly once.
  for (const match of PHONE_PAGE_HTML.matchAll(/\$\("([A-Za-z0-9_-]+)"\)/g)) {
    const id = match[1]!;
    assert.equal((PHONE_PAGE_HTML.match(new RegExp(`id="${id}"`, "g")) ?? []).length, 1, `id ${id}`);
  }
  // The inline script parses.
  const scriptStart = PHONE_PAGE_HTML.lastIndexOf("<script>");
  const scriptEnd = PHONE_PAGE_HTML.lastIndexOf("</script>");
  assert.ok(scriptStart > 0 && scriptEnd > scriptStart);
  assert.doesNotThrow(() => new Function(PHONE_PAGE_HTML.slice(scriptStart + "<script>".length, scriptEnd)));
});

it("serves the page and carries a full session: hello, preview, image, leave", async () => {
  const { dir, server } = serverWithPage();
  try {
    const loopback = await server.start();
    assert.ok(loopback);
    const origin = new URL(loopback).origin;
    const page = await fetch(`${origin}/?s=${"a".repeat(32)}`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await page.text(), /Phone Pen/);
    assert.equal((await fetch(`${origin}/favicon.ico`)).status, 204);
    assert.equal((await fetch(`${origin}/api/session/${"a".repeat(32)}/status`)).status, 410);

    const created = await server.createSession();
    assert.ok(created);
    assert.match(created.id, /^[0-9a-f]{32}$/);
    assert.equal(created.url, `${loopback}?s=${created.id}`.replace("127.0.0.1", hostOf(created.url)));
    assert.ok(created.expiresAt > Date.now());

    const api = `${origin}/api/session/${created.id}`;
    let poll = await server.poll(created.id, 0, 0, 0);
    assert.equal(poll.status, "waiting");
    assert.equal(poll.phoneName, null);

    assert.equal((await fetch(`${api}/hello`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "iPhone 15" }) })).status, 200);
    poll = await server.poll(created.id, 0, 0, 0);
    assert.equal(poll.status, "connected");
    assert.equal(poll.phoneName, "iPhone 15");

    const bodyOf = (bytes: Buffer): BodyInit => new Uint8Array(bytes);
    assert.equal((await fetch(`${api}/preview`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bodyOf(JPEG) })).status, 200);
    poll = await server.poll(created.id, 0, 0, 0);
    assert.equal(poll.previewVersion, 1);
    assert.equal(poll.preview?.version, 1);
    assert.equal(poll.preview?.mime, "image/jpeg");
    assert.equal(Buffer.from(poll.preview!.data, "base64").equals(JPEG), true);
    poll = await server.poll(created.id, 0, 1, 0);
    assert.equal(poll.preview, null, "an unchanged preview is not sent again");

    const drawing = png(1600, 1200);
    const sent = await fetch(`${api}/image`, { method: "POST", headers: { "Content-Type": "image/png" }, body: bodyOf(drawing) });
    assert.equal(sent.status, 200);
    assert.deepEqual(await sent.json(), { ok: true, width: 1600, height: 1200, count: 1 });
    poll = await server.poll(created.id, 0, 1, 0);
    assert.equal(poll.imageCount, 1);
    assert.equal(poll.images.length, 1);
    assert.deepEqual({ width: poll.images[0]!.width, height: poll.images[0]!.height }, { width: 1600, height: 1200 });
    assert.equal(Buffer.from(poll.images[0]!.data, "base64").equals(drawing), true);
    poll = await server.poll(created.id, 1, 1, 0);
    assert.equal(poll.images.length, 0, "an image already collected is not delivered twice");

    const notImage = await fetch(`${api}/image`, { method: "POST", headers: { "Content-Type": "image/png" }, body: bodyOf(Buffer.from("<svg/>")) });
    assert.equal(notImage.status, 400);
    assert.equal((await notImage.json()).code, "not_png");
    const notPreview = await fetch(`${api}/preview`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bodyOf(Buffer.from("plain text")) });
    assert.equal(notPreview.status, 400);

    assert.equal((await fetch(`${api}/leave`, { method: "POST" })).status, 200);
    poll = await server.poll(created.id, 0, 0, 0);
    assert.equal(poll.status, "disconnected");
  } finally { await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

function hostOf(url: string): string {
  return new URL(url).hostname;
}

it("a long poll wakes up as soon as the phone says hello, and closing ends the session", async () => {
  const { dir, server } = serverWithPage();
  try {
    await server.start();
    const created = (await server.createSession())!;
    const started = Date.now();
    const waiting = server.poll(created.id, 0, 0, 5000);
    setTimeout(() => server.recordHello(created.id, "Pixel"), 60);
    const result = await waiting;
    assert.equal(result.status, "connected");
    assert.equal(result.phoneName, "Pixel");
    assert.ok(Date.now() - started < 3000, "long poll answered when the phone arrived");

    assert.equal(server.closeSession(created.id), true);
    const after = await server.poll(created.id, 0, 0, 0);
    assert.equal(after.status, "ended");
    assert.equal(server.recordHello(created.id, "Pixel"), false);
    assert.equal(server.recordPreview(created.id, "image/jpeg", JPEG), false);
    assert.deepEqual(server.recordImage(created.id, png(10, 10)), { ok: false, code: "session_ended" });
  } finally { await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

it("refuses unknown, malformed and over-limit requests without crashing", async () => {
  const { dir, server } = serverWithPage();
  try {
    const loopback = (await server.start())!;
    const origin = new URL(loopback).origin;
    assert.equal((await fetch(`${origin}/nope`)).status, 404);
    assert.equal((await fetch(`${origin}/api/session/xyz/hello`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${origin}/api/session/${"b".repeat(32)}/hello`, { method: "POST", body: "{}" })).status, 410);
    const bodyOf = (bytes: Buffer): BodyInit => new Uint8Array(bytes);
    assert.equal((await fetch(`${origin}/api/session/${"b".repeat(32)}/image`, { method: "POST", body: bodyOf(png(1, 1)) })).status, 410);
    assert.equal((await fetch(`${origin}/api/session/${"b".repeat(32)}/preview`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bodyOf(JPEG) })).status, 410);

    const created = (await server.createSession())!;
    // Oversized preview: refused, session still usable.
    const big = Buffer.alloc(600 * 1024, 1); big.set(JPEG.subarray(0, 3), 0);
    const tooBig = await fetch(`${origin}/api/session/${created.id}/preview`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bodyOf(big) });
    assert.equal(tooBig.status, 413);
    assert.equal(server.recordHello(created.id, "Phone"), true);

    // Only so many drawings per session.
    for (let i = 0; i < 24; i++) assert.equal(server.recordImage(created.id, png(10, 10)).ok, true);
    assert.deepEqual(server.recordImage(created.id, png(10, 10)), { ok: false, code: "too_many" });
  } finally { await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

it("without the page it does not listen, and stop releases the port", async () => {
  const { dir, server } = serverWithPage(false);
  try {
    assert.equal(await server.start(), undefined);
    assert.equal(await server.createSession(), undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  const ok = serverWithPage();
  try {
    const loopback = (await ok.server.start())!;
    const created = (await ok.server.createSession())!;
    assert.equal(created.localOnly, false);
    await ok.server.stop();
    await assert.rejects(fetch(`${loopback}?s=${created.id}`));
  } finally { fs.rmSync(ok.dir, { recursive: true, force: true }); }
});
