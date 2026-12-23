import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { defaultRouteAddress, orderedLanAddresses } from "./lan.ts";
import {
  MAX_IMAGES_PER_SESSION, MAX_PNG_BYTES, MAX_PREVIEW_BYTES, SESSION_ID, SESSION_TTL_MS, hasPngSignature,
  pngDimensions, type DeliveredImage, type PhoneStatus, type PollResult,
} from "./protocol.ts";

interface StoredPreview {
  version: number;
  mime: "image/jpeg" | "image/png";
  bytes: Buffer;
}

interface Session {
  id: string;
  createdAt: number;
  expiresAt: number;
  status: PhoneStatus;
  phoneName: string | null;
  images: DeliveredImage[];
  preview: StoredPreview | null;
  previewVersion: number;
  waiters: Set<() => void>;
}

export interface CreatedSession {
  id: string;
  url: string;
  localOnly: boolean;
  expiresAt: number;
}

const MAX_HELLO_BYTES = 4 * 1024;
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } as const;

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function cleanPhoneName(value: unknown): string {
  if (typeof value !== "string") return "Phone";
  // eslint-disable-next-line no-control-regex
  const name = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return name || "Phone";
}

/** Local HTTP server that serves the bundled phone page and carries the
 * drawing from the phone to the computer over the Wi-Fi network.
 * Nothing leaves the local network: there is no account, no API key and no
 * external service. Every session is protected by a random 128-bit id that
 * only travels inside the QR code shown on the computer. */
export class PhoneServer {
  private server: http.Server | undefined;
  private page = "";
  private url: string | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly directory: string) {}

  /** Load the built phone page from the plugin's dist assets. */
  load(): boolean {
    try {
      this.page = fs.readFileSync(path.join(this.directory, "assets", "phone.html"), "utf8");
      return this.page.length > 0;
    } catch { return false; }
  }

  hasSession(id: string): boolean {
    this.prune();
    return this.sessions.has(id);
  }

  /** Start listening on all interfaces with a fresh ephemeral port. Returns
   * the loopback base URL, or undefined when the page is missing. */
  async start(): Promise<string | undefined> {
    if (this.server) return this.url;
    if (!this.page) this.load();
    if (!this.page) return undefined;
    const server = http.createServer((request, response) => {
      this.handle(request, response).catch(() => {
        if (!response.headersSent) {
          response.writeHead(500, JSON_HEADERS);
          response.end(JSON.stringify({ ok: false, code: "internal" }));
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "0.0.0.0", () => resolve());
    });
    this.server = server;
    const address = server.address() as AddressInfo | null;
    if (!address) return undefined;
    this.url = `http://127.0.0.1:${address.port}/`;
    this.timer = setInterval(() => this.prune(), 60_000);
    this.timer.unref?.();
    return this.url;
  }

  /** Best LAN address to show the learner: the interface the OS actually
   * routes through when it is a usable LAN IPv4, else the best scored private
   * adapter. Never a link-local or virtual switch address while a physical
   * adapter exists. Falls back to loopback (`localOnly`) when no LAN address
   * is available at all. */
  async lanUrl(): Promise<{ url: string; localOnly: boolean }> {
    if (!this.url) return { url: "", localOnly: true };
    const port = new URL(this.url).port;
    const addresses = orderedLanAddresses();
    const route = await defaultRouteAddress();
    const address = (route && addresses.includes(route) ? route : undefined) ?? addresses[0];
    return address ? { url: `http://${address}:${port}/`, localOnly: false } : { url: this.url, localOnly: true };
  }

  /** Open a fresh phone session and return the QR link that reaches it. */
  async createSession(): Promise<CreatedSession | undefined> {
    if (!this.url) return undefined;
    this.prune();
    const lan = await this.lanUrl();
    if (!lan.url) return undefined;
    const id = randomBytes(16).toString("hex");
    const now = Date.now();
    const session: Session = {
      id, createdAt: now, expiresAt: now + SESSION_TTL_MS, status: "waiting", phoneName: null,
      images: [], preview: null, previewVersion: 0, waiters: new Set(),
    };
    this.sessions.set(id, session);
    return { id, url: `${lan.url}?s=${id}`, localOnly: lan.localOnly, expiresAt: session.expiresAt };
  }

  closeSession(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    this.sessions.delete(id);
    this.notify(session);
    return true;
  }

  /** Called by the phone page once it is open and talking to this computer. */
  recordHello(id: string, rawName: unknown): boolean {
    const session = this.liveSession(id);
    if (!session) return false;
    session.status = "connected";
    session.phoneName = cleanPhoneName(rawName);
    this.notify(session);
    return true;
  }

  recordLeave(id: string): void {
    const session = this.liveSession(id);
    if (!session) return;
    if (session.status === "connected") {
      session.status = "disconnected";
      this.notify(session);
    }
  }

  /** Store the latest small live preview (JPEG or PNG bytes). */
  recordPreview(id: string, mime: string, bytes: Buffer): boolean {
    const session = this.liveSession(id);
    if (!session) return false;
    if (mime !== "image/jpeg" && mime !== "image/png") return false;
    if (mime === "image/jpeg" ? !isJpeg(bytes) : !hasPngSignature(bytes)) return false;
    session.previewVersion += 1;
    session.preview = { version: session.previewVersion, mime, bytes };
    // A preview proves the phone is still there.
    if (session.status !== "connected") session.status = "connected";
    this.notify(session);
    return true;
  }

  /** Store a drawing sent from the phone. Returns a short error code on refusal. */
  recordImage(id: string, bytes: Buffer): { ok: true; width: number; height: number; count: number } | { ok: false; code: "session_ended" | "not_png" | "too_many" } {
    const session = this.liveSession(id);
    if (!session) return { ok: false, code: "session_ended" };
    const size = pngDimensions(bytes);
    if (!size || bytes.length > MAX_PNG_BYTES) return { ok: false, code: "not_png" };
    if (session.images.length >= MAX_IMAGES_PER_SESSION) return { ok: false, code: "too_many" };
    session.images.push({ width: size.width, height: size.height, data: bytes.toString("base64") });
    if (session.status !== "connected") { session.status = "connected"; }
    this.notify(session);
    return { ok: true, width: size.width, height: size.height, count: session.images.length };
  }

  /** Long-poll view of a session. Resolves as soon as something changed past
   * the caller's cursors, or after `waitMs` (0 = answer immediately). */
  async poll(id: string, imagesSeen: number, previewVersion: number, waitMs: number): Promise<PollResult> {
    this.prune();
    const initial = this.sessions.get(id);
    if (!initial) return this.endedResult(previewVersion);
    const initialStatus = initial.status;
    const changed = (): boolean => {
      const session = this.sessions.get(id);
      if (!session) return true;
      return session.status !== initialStatus || session.images.length > imagesSeen || session.previewVersion !== previewVersion;
    };
    const wait = Math.min(Math.max(0, waitMs), 20_000);
    if (!changed() && wait > 0) await this.waitFor(initial, wait);
    return this.buildPoll(id, imagesSeen, previewVersion);
  }

  private buildPoll(id: string, imagesSeen: number, previewVersion: number): PollResult {
    const session = this.sessions.get(id);
    if (!session) return this.endedResult(previewVersion);
    const from = Math.min(Math.max(0, imagesSeen), session.images.length);
    const preview = session.preview && session.preview.version !== previewVersion
      ? { version: session.preview.version, mime: session.preview.mime, data: session.preview.bytes.toString("base64") }
      : null;
    return {
      ok: true, status: session.status, phoneName: session.phoneName, images: session.images.slice(from),
      imageCount: session.images.length, previewVersion: session.previewVersion, preview, expiresAt: session.expiresAt,
    };
  }

  private endedResult(previewVersion: number): PollResult {
    return { ok: true, status: "ended", phoneName: null, images: [], imageCount: 0, previewVersion, preview: null, expiresAt: 0 };
  }

  private liveSession(id: string): Session | undefined {
    this.prune();
    if (!SESSION_ID.test(id)) return undefined;
    return this.sessions.get(id);
  }

  private notify(session: Session): void {
    const waiters = [...session.waiters];
    session.waiters.clear();
    for (const resolve of waiters) resolve();
  }

  private waitFor(session: Session, ms: number): Promise<void> {
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        session.waiters.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      timer.unref?.();
      session.waiters.add(finish);
    });
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, session] of [...this.sessions]) {
      if (session.expiresAt > now) continue;
      this.sessions.delete(id);
      this.notify(session);
    }
  }

  private readBody(request: http.IncomingMessage, limit: number): Promise<Buffer | "too_large"> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0, settled = false;
      const finish = (value: Buffer | "too_large") => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      request.on("data", chunk => {
        if (settled) return;
        size += (chunk as Buffer).length;
        if (size > limit) { finish("too_large"); request.resume(); return; }
        chunks.push(chunk as Buffer);
      });
      request.on("end", () => finish(Buffer.concat(chunks)));
      request.on("error", reject);
    });
  }

  private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const json = (status: number, body: unknown) => {
      response.writeHead(status, JSON_HEADERS);
      response.end(JSON.stringify(body));
    };
    const url = new URL(request.url ?? "/", "http://phone-pen.local");
    const urlPath = url.pathname;
    const method = request.method ?? "GET";

    if (method === "GET" && (urlPath === "/" || urlPath === "/index.html" || urlPath === "/phone.html")) {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      });
      response.end(this.page);
      return;
    }
    if (urlPath === "/favicon.ico") { response.writeHead(204); response.end(); return; }

    const match = /^\/api\/session\/([0-9a-f]{32})\/(hello|leave|preview|image|status)$/.exec(urlPath);
    if (!match) { json(404, { ok: false, code: "not_found" }); return; }
    const id = match[1]!, rawAction = match[2]!;
    // `image` and `preview` are ASCII; keep a single action union.
    const action = rawAction as "hello" | "leave" | "preview" | "image" | "status";

    if (action === "status" && method === "GET") {
      if (this.hasSession(id)) json(200, { ok: true });
      else json(410, { ok: false, code: "session_ended" });
      return;
    }
    if (action === "hello" && method === "POST") {
      const body = await this.readBody(request, MAX_HELLO_BYTES);
      if (body === "too_large") { json(413, { ok: false, code: "too_large" }); return; }
      let name: unknown;
      try { name = body.length ? (JSON.parse(body.toString("utf8")) as { name?: unknown }).name : undefined; } catch { name = undefined; }
      if (this.recordHello(id, name)) json(200, { ok: true });
      else json(410, { ok: false, code: "session_ended" });
      return;
    }
    if (action === "leave" && method === "POST") {
      request.resume();
      this.recordLeave(id);
      json(200, { ok: true });
      return;
    }
    if (action === "preview" && method === "POST") {
      const body = await this.readBody(request, MAX_PREVIEW_BYTES);
      if (body === "too_large") { json(413, { ok: false, code: "too_large" }); return; }
      const mime = String(request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
      if (!this.hasSession(id)) { json(410, { ok: false, code: "session_ended" }); return; }
      if (this.recordPreview(id, mime, body)) json(200, { ok: true });
      else json(400, { ok: false, code: "bad_preview" });
      return;
    }
    if (action === "image" && method === "POST") {
      const body = await this.readBody(request, MAX_PNG_BYTES);
      if (body === "too_large") { json(413, { ok: false, code: "too_large" }); return; }
      const result = this.recordImage(id, body);
      if (result.ok) json(200, { ok: true, width: result.width, height: result.height, count: result.count });
      else if (result.code === "session_ended") json(410, { ok: false, code: result.code });
      else if (result.code === "too_many") json(429, { ok: false, code: result.code });
      else json(400, { ok: false, code: result.code });
      return;
    }
    json(405, { ok: false, code: "method_not_allowed" });
  }

  async stop(): Promise<void> {
    if (this.timer) { clearInterval(this.timer); this.timer = undefined; }
    for (const session of this.sessions.values()) this.notify(session);
    this.sessions.clear();
    const server = this.server;
    this.server = undefined;
    this.url = undefined;
    if (!server) return;
    server.closeAllConnections?.();
    await new Promise<void>(resolve => { server.close(() => resolve()); });
  }
}
