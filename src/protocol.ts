/** Types, limits and validators shared by the backend server, the frontend
 * panel and the tests. No network service is involved: the phone talks to the
 * plugin's own local HTTP server. */

/** The session id is a 128-bit random capability that travels only inside the QR link. */
export const SESSION_ID = /^[0-9a-f]{32}$/;
/** Same sanity bound as before base64: the host resizes and applies model limits on submission. */
export const MAX_PNG_BYTES = 8 * 1024 * 1024;
/** Live previews are small downscaled JPEGs. */
export const MAX_PREVIEW_BYTES = 512 * 1024;
export const MAX_IMAGES_PER_SESSION = 24;
/** How long one QR code stays usable after it was shown. */
export const SESSION_TTL_MS = 4 * 60 * 60_000;
export const MAX_POLL_WAIT_MS = 20_000;

export type PhoneStatus = "waiting" | "connected" | "disconnected" | "ended";

export interface DeliveredImage {
  width: number;
  height: number;
  /** Base64 of the PNG file. */
  data: string;
}

export interface DeliveredPreview {
  version: number;
  mime: "image/jpeg" | "image/png";
  /** Base64 of the preview image. */
  data: string;
}

export interface PollResult {
  ok: true;
  status: PhoneStatus;
  phoneName: string | null;
  /** Images delivered since the caller's `imagesSeen`. */
  images: DeliveredImage[];
  imageCount: number;
  previewVersion: number;
  /** Present only when the preview changed since the caller's `previewVersion`. */
  preview: DeliveredPreview | null;
  expiresAt: number;
}

export type SessionOpenResult =
  | { ok: true; id: string; url: string; localOnly: boolean; expiresAt: number }
  | { ok: false; code: "server_failed" | "page_missing" };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export function hasPngSignature(bytes: Uint8Array): boolean {
  return bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/** Width and height from a PNG's IHDR chunk (first chunk, always present). */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (!hasPngSignature(bytes) || bytes.length < 24) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (width < 1 || height < 1 || width > 16_384 || height > 16_384) return undefined;
  return { width, height };
}

export function parseSessionOpen(value: unknown): SessionOpenResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid phone session.");
  const input = value as Record<string, unknown>;
  if (input.ok === true) {
    if (typeof input.id !== "string" || !SESSION_ID.test(input.id) || typeof input.url !== "string" ||
      !/^http:\/\/[^\s]+$/.test(input.url) || typeof input.localOnly !== "boolean" || typeof input.expiresAt !== "number")
      throw new Error("Invalid phone session.");
    return { ok: true, id: input.id, url: input.url, localOnly: input.localOnly, expiresAt: input.expiresAt };
  }
  if (input.ok === false && (input.code === "server_failed" || input.code === "page_missing")) return { ok: false, code: input.code };
  throw new Error("Invalid phone session.");
}

const STATUSES: readonly PhoneStatus[] = ["waiting", "connected", "disconnected", "ended"];
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

export function parsePoll(value: unknown): PollResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid phone session state.");
  const input = value as Record<string, unknown>;
  if (input.ok !== true || !STATUSES.includes(input.status as PhoneStatus) ||
    (input.phoneName !== null && typeof input.phoneName !== "string") || !isCount(input.imageCount) ||
    !isCount(input.previewVersion) || typeof input.expiresAt !== "number" || !Array.isArray(input.images))
    throw new Error("Invalid phone session state.");
  const images: DeliveredImage[] = input.images.map(item => {
    const image = item as Record<string, unknown> | null;
    if (!image || typeof image !== "object" || typeof image.data !== "string" || !isCount(image.width) || !isCount(image.height))
      throw new Error("Invalid phone session state.");
    return { width: image.width, height: image.height, data: image.data };
  });
  let preview: DeliveredPreview | null = null;
  if (input.preview !== null && input.preview !== undefined) {
    const raw = input.preview as Record<string, unknown>;
    if (typeof raw !== "object" || (raw.mime !== "image/jpeg" && raw.mime !== "image/png") || !isCount(raw.version) || typeof raw.data !== "string")
      throw new Error("Invalid phone session state.");
    preview = { version: raw.version, mime: raw.mime, data: raw.data };
  }
  return {
    ok: true, status: input.status as PhoneStatus, phoneName: input.phoneName as string | null, images,
    imageCount: input.imageCount, previewVersion: input.previewVersion, preview, expiresAt: input.expiresAt,
  };
}

/** Decode a base64 payload into bytes (the panel hands PNG bytes to PendingDrawings). */
export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
