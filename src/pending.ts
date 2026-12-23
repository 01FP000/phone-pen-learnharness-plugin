import type { DrawingImage } from "./submission.ts";

/** Drawings the learner inserted from the phone and has not sent yet.
 * Window memory only: nothing is written to disk or sent anywhere until the
 * learner submits, and then only through the host's native submission. */

export const MAX_PENDING = 4;
/** Sanity bound before base64; the host resizes and applies its own model limits on submission. */
export const MAX_PNG_BYTES = 8 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface PendingDrawing {
  readonly id: number;
  readonly image: DrawingImage;
  /** Kept for the preview thumbnail only. */
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
}
export interface Captured { readonly sessionId: string; readonly ids: readonly number[]; readonly images: readonly DrawingImage[] }

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

export class PendingDrawings {
  private readonly sessions = new Map<string, PendingDrawing[]>();
  private readonly listeners = new Set<() => void>();
  private nextId = 0;
  constructor(private readonly changed: () => void = () => {}) {}

  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private publish(): void { this.changed(); for (const listener of [...this.listeners]) listener(); }

  list(sessionId: string): readonly PendingDrawing[] { return this.sessions.get(sessionId) ?? []; }
  count(sessionId: string): number { return this.list(sessionId).length; }

  add(sessionId: string, png: Uint8Array, width: number, height: number): PendingDrawing {
    if (!(png instanceof Uint8Array) || png.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((byte, index) => png[index] !== byte))
      throw new Error("The drawing did not arrive as a PNG image. Press Insert again.");
    if (png.length > MAX_PNG_BYTES) throw new Error("This drawing is too large to attach. Clear part of it and press Insert again.");
    const current = this.list(sessionId);
    if (current.length >= MAX_PENDING) throw new Error(`${MAX_PENDING} drawings are already waiting. Send your answer or remove one first.`);
    const copy = png.slice();
    const drawing: PendingDrawing = Object.freeze({ id: ++this.nextId, png: copy, width, height,
      image: Object.freeze({ type: "image" as const, mimeType: "image/png" as const, data: toBase64(copy) }) });
    this.sessions.set(sessionId, [...current, drawing]);
    this.publish();
    return drawing;
  }
  remove(sessionId: string, id: number): boolean {
    const current = this.list(sessionId), next = current.filter(drawing => drawing.id !== id);
    if (next.length === current.length) return false;
    if (next.length) this.sessions.set(sessionId, next); else this.sessions.delete(sessionId);
    this.publish();
    return true;
  }
  /** Freeze what one submission attempt takes; later inserts belong to the next attempt. */
  capture(sessionId: string): Captured {
    const current = this.list(sessionId);
    return { sessionId, ids: current.map(drawing => drawing.id), images: current.map(drawing => drawing.image) };
  }
  /** Only the host's acknowledged acceptance clears drawings, and only the captured ones. */
  accepted(captured: Captured): void {
    const taken = new Set(captured.ids);
    const current = this.list(captured.sessionId), next = current.filter(drawing => !taken.has(drawing.id));
    if (next.length === current.length) return;
    if (next.length) this.sessions.set(captured.sessionId, next); else this.sessions.delete(captured.sessionId);
    this.publish();
  }
  dispose(): void { this.sessions.clear(); this.listeners.clear(); }
}
