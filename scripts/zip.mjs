/** Minimal, dependency-free ZIP writer and reader for release packages.
 *
 * The community catalog accepts one ZIP of the built dist/ contents: single
 * volume, stored or deflated, regular files only, portable ASCII names, no
 * symlinks, no encryption, no ZIP64 and no duplicate or case-colliding paths.
 * This module writes such archives deterministically (stable bytes and SHA-256
 * for the same inputs) and re-reads them to verify every entry's CRC and size.
 */
import zlib from "node:zlib";

export const ZIP_LIMITS = Object.freeze({
  compressedTotal: 16 * 1024 * 1024,
  expandedTotal: 48 * 1024 * 1024,
  expandedFile: 16 * 1024 * 1024,
  entries: 768,
  segmentLength: 128,
  pathLength: 240,
  segments: 16,
});

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Returns a reason when `name` is not a portable package path, else undefined. */
export function checkEntryName(name) {
  if (typeof name !== "string" || name.length === 0) return "empty name";
  if (name.length > ZIP_LIMITS.pathLength) return `path longer than ${ZIP_LIMITS.pathLength}`;
  if (name.includes("\\")) return "backslash in path";
  if (name.startsWith("/") || name.endsWith("/")) return "absolute path or trailing slash";
  const segments = name.split("/");
  if (segments.length > ZIP_LIMITS.segments) return `more than ${ZIP_LIMITS.segments} segments`;
  for (const segment of segments) {
    if (segment.length === 0) return "empty path segment";
    if (segment.length > ZIP_LIMITS.segmentLength) return `segment longer than ${ZIP_LIMITS.segmentLength}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)) return "segment must start with a letter or digit and use only letters, digits, dots, underscores or hyphens";
    if (segment.endsWith(".")) return "segment ends with a dot";
    if (WINDOWS_RESERVED.test(segment.split(".")[0])) return "Windows device name";
  }
  return undefined;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const day = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

/** Write entries [{ name, data }] as a deterministic single-volume ZIP buffer. */
export function createZip(entries, { modified = new Date(Date.UTC(2026, 0, 1)) } = {}) {
  const seen = new Set();
  const locals = [];
  const centrals = [];
  let offset = 0;
  const { time, date } = dosDateTime(modified);
  for (const entry of [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const problem = checkEntryName(entry.name);
    if (problem) throw new Error(`Unsafe archive entry "${entry.name}": ${problem}`);
    const key = entry.name.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate archive entry: ${entry.name}`);
    seen.add(key);
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    if (data.length > ZIP_LIMITS.expandedFile) throw new Error(`Entry too large: ${entry.name}`);
    const crc = crc32(data);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const payload = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(0, 6); // flags: none (ASCII names, no encryption)
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    locals.push(local, name, payload);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8); // flags
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attributes
    central.writeUInt32LE(0, 38); // external attributes: regular file
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + payload.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4); // this disk
  end.writeUInt16LE(0, 6); // central directory disk
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20); // comment length
  return Buffer.concat([...locals, centralBytes, end]);
}

/** Read and verify a ZIP buffer written in the layout above. Throws on any
 *  encryption, multi-volume/ZIP64 marker, unsupported method, bad CRC or size,
 *  duplicate name or unsafe path. Returns entries [{ name, data }]. */
export function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error("Not a ZIP archive");
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Missing end of central directory");
  if (buffer.readUInt16LE(eocd + 4) !== 0 || buffer.readUInt16LE(eocd + 6) !== 0) throw new Error("Multi-volume archives are not allowed");
  if (buffer.readUInt16LE(eocd + 8) !== buffer.readUInt16LE(eocd + 10)) throw new Error("Inconsistent entry counts");
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) throw new Error("ZIP64 archives are not allowed");
  if (buffer.readUInt16LE(eocd + 20) !== 0) throw new Error("Archive comments are not allowed");
  if (count > ZIP_LIMITS.entries) throw new Error(`Too many entries: ${count}`);
  if (centralOffset + centralSize > eocd) throw new Error("Central directory out of bounds");

  const entries = [];
  const seen = new Set();
  let cursor = centralOffset;
  let expandedTotal = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > eocd || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Bad central directory entry");
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const expandedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    if (flags & 0x1) throw new Error("Encrypted entries are not allowed");
    if (flags & ~0x0800) throw new Error("Unsupported general-purpose flags");
    if (method !== 0 && method !== 8) throw new Error(`Unsupported compression method ${method}`);
    if (extraLength !== 0 || commentLength !== 0) throw new Error("Unexpected extra field or comment in central directory");
    if (compressedSize === 0xffffffff || expandedSize === 0xffffffff || localOffset === 0xffffffff) throw new Error("ZIP64 entries are not allowed");
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    const problem = checkEntryName(name);
    if (problem) throw new Error(`Unsafe archive entry "${name}": ${problem}`);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate or case-colliding entry: ${name}`);
    seen.add(key);
    if (expandedSize > ZIP_LIMITS.expandedFile) throw new Error(`Entry too large: ${name}`);
    expandedTotal += expandedSize;
    if (expandedTotal > ZIP_LIMITS.expandedTotal) throw new Error("Archive expands beyond the 48 MiB limit");

    if (localOffset + 30 > centralOffset || buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Bad local header for ${name}`);
    const localFlags = buffer.readUInt16LE(localOffset + 6);
    const localMethod = buffer.readUInt16LE(localOffset + 8);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    if (localFlags !== flags || localMethod !== method) throw new Error(`Local header mismatch for ${name}`);
    if (buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString("utf8") !== name) throw new Error(`Local name mismatch for ${name}`);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > centralOffset) throw new Error(`Truncated data for ${name}`);
    const payload = buffer.subarray(dataStart, dataStart + compressedSize);
    let data;
    try { data = method === 8 ? zlib.inflateRawSync(payload) : Buffer.from(payload); }
    catch (error) { throw new Error(`Cannot inflate ${name}: ${error instanceof Error ? error.message : error}`); }
    if (data.length !== expandedSize) throw new Error(`Size mismatch for ${name}`);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch for ${name}`);
    entries.push({ name, data });
    cursor += 46 + nameLength;
  }
  return entries;
}
