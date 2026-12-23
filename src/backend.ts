import type { PluginBackendContext } from "learnharness-plugin-api";
import { PhoneServer } from "./phone-server.ts";
import { MAX_POLL_WAIT_MS, SESSION_ID, type SessionOpenResult } from "./protocol.ts";

export interface BackendOptions {
  /** Test hook: override the LAN address chooser. */
  server?: PhoneServer;
}

function parseId(input: unknown): string {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !SESSION_ID.test(id)) throw new Error("Expected a valid session id.");
  return id;
}

function parsePollRequest(input: unknown): { id: string; imagesSeen: number; previewVersion: number; wait: number } {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected a poll request.");
  const value = input as Record<string, unknown>;
  const id = parseId(value);
  const count = (raw: unknown) => typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : 0;
  const wait = typeof value.wait === "number" && Number.isFinite(value.wait)
    ? Math.min(MAX_POLL_WAIT_MS, Math.max(0, value.wait)) : 0;
  return { id, imagesSeen: count(value.imagesSeen), previewVersion: count(value.previewVersion), wait };
}

/** Phone Pen backend: a small local HTTP server that serves the phone page
 * and carries drawings straight from the phone to this computer over the
 * Wi-Fi network. No account, no API key, no external service, no files. */
export function activate(ctx: PluginBackendContext, options: BackendOptions = {}): () => void {
  let disposed = false;
  const assertActive = () => { if (disposed || ctx.signal.aborted) throw new Error("Phone Pen is disabled."); };
  const server = options.server ?? new PhoneServer(ctx.directory);

  const off = [
    ctx.handle("session-open", async (): Promise<SessionOpenResult> => {
      assertActive();
      try {
        const loopback = await server.start();
        if (!loopback) return { ok: false, code: "page_missing" };
        const created = await server.createSession();
        if (!created) return { ok: false, code: "server_failed" };
        return { ok: true, ...created };
      } catch {
        return { ok: false, code: "server_failed" };
      }
    }),
    ctx.handle("session-poll", async input => {
      assertActive();
      const request = parsePollRequest(input);
      return server.poll(request.id, request.imagesSeen, request.previewVersion, request.wait);
    }),
    ctx.handle("session-close", input => {
      assertActive();
      server.closeSession(parseId(input));
      return { ok: true } as const;
    }),
  ];

  return () => {
    if (disposed) return;
    disposed = true;
    for (const unregister of off) unregister();
    void server.stop();
  };
}
