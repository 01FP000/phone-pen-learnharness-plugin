/** Build, package and preflight the community release ZIP.
 *
 *   node scripts/release.mjs
 *
 * Writes phone-pen-<version>.zip in the repository root with the contents of
 * dist/ at the ZIP root, exactly as the LearnHarness community catalog expects:
 * one public asset uploaded to a GitHub Release at tag v<version>. The archive
 * is then re-read and checked (CRC, sizes, manifest identity, built entries,
 * limits, no stray or private files) before the script reports its SHA-256.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ZIP_LIMITS, checkEntryName, createZip, readZip } from "./zip.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const MANIFEST_LIMIT = 32 * 1024;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_IDS = new Set(["flashcards", "coding-questions", "drawing-pad", "rich-code-blocks", "session-notes"]);
const ALLOWED_ROOT_DOCS = new Set(["LICENSE", "README.md", "THIRD-PARTY.md", "CHANGELOG.md"]);
const FORBIDDEN = /^(?:data|node_modules|\.git)$|^(?:\.env(?:\..*)?|auth\.json|.*-credentials\.json.*)$/i;
const HOSTED_SERVICE = [[/remotedraw/i, "RemoteDraw"], [/rd_sk_/, "API key prefix"], [/api\.remotedraw\.com/i, "hosted API"]];

function fail(message) { throw new Error(`[release] ${message}`); }
const kib = value => `${(value / 1024).toFixed(1)} KiB`;

function validVersion(value, label, digits = 8) {
  if (typeof value !== "string" || !VERSION.test(value) || value.split(".").some(part => part.length > digits)) {
    fail(`manifest ${label} must be a plain x.y.z version (no leading zeroes, max ${digits} digits per component)`);
  }
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) fail("manifest.json is not an object");
  if (manifest.apiVersion !== 1) fail("manifest apiVersion must be 1");
  const { id, name, version, minAppVersion, author, description, icon, main, backend, styles } = manifest;
  if (typeof id !== "string" || id.length > 80 || !ID.test(id)) fail("manifest id must be lowercase ASCII letters/digits with hyphens, at most 80 characters");
  if (RESERVED_IDS.has(id)) fail(`manifest id "${id}" is reserved for a LearnHarness core plugin`);
  if (typeof name !== "string" || !name.trim() || name.length > 128) fail("manifest name is required (up to 128 characters)");
  validVersion(version, "version");
  validVersion(minAppVersion, "minAppVersion", 4);
  if (author !== undefined && (typeof author !== "string" || author.length > 128)) fail("manifest author must be a string up to 128 characters");
  if (description !== undefined && (typeof description !== "string" || description.length > 512)) fail("manifest description must be a string up to 512 characters");
  if (icon !== undefined && (typeof icon !== "string" || icon.length > 64 || !ID.test(icon))) fail("manifest icon must be a lowercase kebab-case Lucide name");
  if (!main && !backend) fail("manifest must name a main (.js) or backend (.cjs) entry");
  for (const [key, value, extension] of [["main", main, ".js"], ["backend", backend, ".cjs"], ["styles", styles, ".css"]]) {
    if (value === undefined) continue;
    if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) || !value.endsWith(extension)) {
      fail(`manifest ${key} must be a root ${extension} file name`);
    }
  }
  if (styles && !main) fail("manifest styles requires a main entry");
  return manifest;
}

function checkBuiltFile(relative, bytes, manifest) {
  if (!relative) fail("empty relative path");
  if (FORBIDDEN.test(relative) || relative.split("/").some(segment => FORBIDDEN.test(segment))) fail(`refusing non-distributable entry: ${relative}`);
  const problem = checkEntryName(relative);
  if (problem) fail(`unsafe package path "${relative}": ${problem}`);
  if (bytes.length === 0) fail(`empty file in package: ${relative}`);
  if (bytes.length > ZIP_LIMITS.expandedFile) fail(`file exceeds the 16 MiB limit: ${relative}`);
  const top = relative.split("/")[0];
  const declared = [manifest.main, manifest.backend, manifest.styles].filter(Boolean);
  if (relative.includes("/")) {
    if (top !== "assets") fail(`files outside the root and assets/ are not packaged: ${relative}`);
  } else if (relative !== "manifest.json" && !declared.includes(relative) && !ALLOWED_ROOT_DOCS.has(relative)) {
    fail(`stray root file: ${relative}`);
  }
}

function listDist(directory, prefix = "") {
  const files = [];
  for (const name of fs.readdirSync(directory).sort()) {
    const full = path.join(directory, name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) fail(`refusing symlink in dist: ${full}`);
    const relative = prefix ? `${prefix}/${name}` : name;
    if (stat.isDirectory()) files.push(...listDist(full, relative));
    else if (stat.isFile()) files.push({ name: relative, data: fs.readFileSync(full) });
    else fail(`refusing non-regular file in dist: ${full}`);
  }
  return files;
}

// 1. Fresh build (writes dist/ only; refuses symlinked dist or misplaced dist/data).
execFileSync(process.execPath, [path.join(root, "scripts", "build.mjs")], { cwd: root, stdio: "inherit" });

// 2. Identity from the built manifest, not the source manifest.
const manifestPath = path.join(dist, "manifest.json");
if (!fs.existsSync(manifestPath)) fail("dist/manifest.json is missing after the build");
const manifestBytes = fs.readFileSync(manifestPath);
if (manifestBytes.length > MANIFEST_LIMIT) fail(`manifest.json exceeds ${MANIFEST_LIMIT} bytes`);
let manifest;
try { manifest = JSON.parse(manifestBytes.toString("utf8")); } catch { fail("dist/manifest.json is not valid JSON"); }
validateManifest(manifest);
for (const entry of [manifest.main, manifest.backend, manifest.styles].filter(Boolean)) {
  const file = path.join(dist, entry);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size === 0) fail(`declared entry missing or empty: ${entry}`);
}

// 3. Collect and check every built file.
const files = listDist(dist);
if (files.length > ZIP_LIMITS.entries) fail(`package has ${files.length} entries (limit ${ZIP_LIMITS.entries})`);
let expandedTotal = 0;
for (const file of files) {
  checkBuiltFile(file.name, file.data, manifest);
  expandedTotal += file.data.length;
}
if (expandedTotal > ZIP_LIMITS.expandedTotal) fail("package expands beyond the 48 MiB limit");

// Source checks that only make sense on the shipped bundles.
for (const entry of [manifest.main, manifest.backend].filter(Boolean)) {
  const text = files.find(file => file.name === entry).data.toString("utf8");
  for (const [needle, label] of HOSTED_SERVICE) if (needle.test(text)) fail(`a hosted-service reference ended up in ${entry}: ${label}`);
}

// 4. Write the deterministic single-volume ZIP with dist/ contents at its root.
const zipName = `${manifest.id}-${manifest.version}.zip`;
const zipPath = path.join(root, zipName);
const zip = createZip(files);
if (zip.length > ZIP_LIMITS.compressedTotal) fail("compressed package exceeds the 16 MiB limit");
fs.writeFileSync(zipPath, zip);

// 5. Preflight the exact bytes that will be uploaded.
const archived = readZip(fs.readFileSync(zipPath));
if (archived.length !== files.length) fail(`archive has ${archived.length} entries, dist has ${files.length}`);
for (const file of files) {
  const entry = archived.find(item => item.name === file.name);
  if (!entry) fail(`archive is missing ${file.name}`);
  if (!entry.data.equals(file.data)) fail(`archive entry differs from dist: ${file.name}`);
  checkBuiltFile(entry.name, entry.data, manifest);
}
const archivedManifest = archived.find(entry => entry.name === "manifest.json");
if (!archivedManifest) fail("archive has no root manifest.json");
let archivedIdentity;
try { archivedIdentity = JSON.parse(archivedManifest.data.toString("utf8")); } catch { fail("archived manifest.json is not valid JSON"); }
validateManifest(archivedIdentity);
for (const key of ["id", "name", "version", "minAppVersion", "author", "description", "icon", "main", "backend", "styles", "apiVersion"]) {
  if (archivedIdentity[key] !== manifest[key]) fail(`archived manifest ${key} differs from the built manifest`);
}
for (const entry of [archivedIdentity.main, archivedIdentity.backend, archivedIdentity.styles].filter(Boolean)) {
  const file = archived.find(item => item.name === entry);
  if (!file || file.data.length === 0) fail(`archived declared entry missing or empty: ${entry}`);
}
if (archived.some(entry => /^dist\//i.test(entry.name) || entry.name === `dist`)) fail("archive must not contain a dist/ wrapper");

// 6. Report.
const sha256 = createHash("sha256").update(zip).digest("hex");
console.log("");
console.log(`Release package: ${zipName}`);
for (const entry of archived) console.log(`  ${entry.name.padEnd(38)} ${String(entry.data.length).padStart(8)} bytes`);
console.log(`  ${"expanded total".padEnd(38)} ${String(expandedTotal).padStart(8)} bytes  (${kib(expandedTotal)})`);
console.log(`  ${"compressed archive".padEnd(38)} ${String(zip.length).padStart(8)} bytes  (${kib(zip.length)})`);
console.log(`  ${"entries".padEnd(38)} ${String(archived.length).padStart(8)}`);
console.log(`  sha256 ${sha256}`);
console.log("");
console.log(`Preflight passed. Upload this exact file to the GitHub Release tagged v${manifest.version}:`);
console.log(`  gh release create v${manifest.version} "${zipName}" --title "${manifest.name} ${manifest.version}" --notes-file CHANGELOG.md`);
