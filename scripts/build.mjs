/** Build the installable package into dist/ only. Sibling data/ is never touched. */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(root, "dist");
try {
  if (fs.lstatSync(output).isSymbolicLink()) throw new Error("Refusing to build into a symlinked dist directory.");
  try { fs.lstatSync(path.join(output, "data")); throw new Error("Refusing to build over dist/data; preserve plugin data outside dist first."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
} catch (error) { if (error.code !== "ENOENT") throw error; }
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

const common = { absWorkingDir: root, bundle: true, target: "es2022", minify: true, legalComments: "eof", metafile: true, logLevel: "warning" };
const frontend = await build({ ...common, entryPoints: ["src/main.ts"], outfile: path.join(output, "main.js"), format: "esm", platform: "browser" });
const backend = await build({ ...common, entryPoints: ["src/backend.ts"], outfile: path.join(output, "backend.cjs"), format: "cjs", platform: "node" });

for (const result of [frontend, backend]) for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.startsWith("src/") && !input.startsWith("node_modules/")) throw new Error(`Unexpected runtime input: ${input}`);
}
// The old hosted service (account + API key) must never come back into a bundle.
const bundles = fs.readFileSync(path.join(output, "main.js"), "utf8") + fs.readFileSync(path.join(output, "backend.cjs"), "utf8");
for (const [needle, label] of [[/remotedraw/i, "RemoteDraw"], [/rd_sk_/, "API key prefix"], [/api\.remotedraw\.com/i, "hosted API"]]) {
  if (needle.test(bundles)) throw new Error(`A hosted-service reference ended up in a bundle: ${label}`);
}

// Text files are copied with LF line endings only, so a build from a Windows
// CRLF working tree is byte-identical to one from a fresh LF clone: the
// release ZIP and its SHA-256 are reproducible on every platform.
const writeLf = (destination, text) => fs.writeFileSync(destination, text.replace(/\r\n/g, "\n"), "utf8");
for (const file of ["manifest.json", "README.md", "LICENSE", "THIRD-PARTY.md"]) {
  if (fs.existsSync(path.join(root, file))) writeLf(path.join(output, file), fs.readFileSync(path.join(root, file), "utf8"));
}
writeLf(path.join(output, "styles.css"), fs.readFileSync(path.join(root, "src/styles.css"), "utf8"));
// License texts live under assets/: the catalog installer copies root files and
// the assets/ subtree (anything else could be treated as a stray directory).
fs.mkdirSync(path.join(output, "assets", "licenses"), { recursive: true });
for (const [pkg, candidates, out] of [
  ["qrcode", ["LICENSE"], "qrcode-LICENSE"],
  ["dijkstrajs", ["LICENSE.md", "LICENSE"], "dijkstrajs-LICENSE.md"],
]) {
  const source = candidates.map(name => path.join(root, "node_modules", pkg, name)).find(file => fs.existsSync(file));
  if (!source) throw new Error(`Missing license file for bundled dependency: ${pkg}`);
  writeLf(path.join(output, "assets", "licenses", out), fs.readFileSync(source, "utf8"));
}

// The phone page is a plain string literal in src/phone-page.ts. Extract it
// without evaluating the module so the emitted phone.html is byte-exact.
{
  const source = fs.readFileSync(path.join(root, "src/phone-page.ts"), "utf8").replace(/\r\n/g, "\n");
  const marker = "export const PHONE_PAGE_HTML = `";
  const start = source.indexOf(marker);
  const end = source.indexOf("\n`;", start);
  const template = start >= 0 && end > start ? source.slice(start + marker.length, end + 1) : undefined;
  if (!template || template.length < 5000 || template.includes("${") || template.includes("\\")) {
    throw new Error("Phone page template extraction failed.");
  }
  // assets/ is the published place for packaged assets; the catalog installer
  // copies every root file and the assets/ subtree.
  fs.writeFileSync(path.join(output, "assets", "phone.html"), template, "utf8");
}

const ROOT_FILES = ["LICENSE", "README.md", "THIRD-PARTY.md", "backend.cjs", "main.js", "manifest.json", "styles.css"];
const strays = fs.readdirSync(output).filter(name => !ROOT_FILES.includes(name) && name !== "assets");
if (strays.length) throw new Error(`Stray files at the package root: ${strays.join(", ")}`);

const files = [];
(function walk(directory) {
  for (const name of fs.readdirSync(directory).sort()) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name.length > 128) throw new Error(`Unsafe package file name: ${name}`);
    const file = path.join(directory, name);
    if (fs.statSync(file).isDirectory()) walk(file); else files.push(file);
  }
})(output);
const size = file => { const bytes = fs.readFileSync(file); return { bytes: bytes.length, gzip: zlib.gzipSync(bytes).length }; };
const sum = list => list.map(size).reduce((total, item) => ({ bytes: total.bytes + item.bytes, gzip: total.gzip + item.gzip }), { bytes: 0, gzip: 0 });
const kib = value => `${(value / 1024).toFixed(1)} KiB`;
const report = (label, value) => console.log(`${label.padEnd(34)} ${kib(value.bytes).padStart(11)}  gzip ${kib(value.gzip).padStart(10)}`);
report("main.js (frontend)", size(path.join(output, "main.js")));
report("styles.css", size(path.join(output, "styles.css")));
report("backend.cjs (local server)", size(path.join(output, "backend.cjs")));
report("assets/phone.html (served to phone)", size(path.join(output, "assets", "phone.html")));
report(`whole package (${files.length} files)`, sum(files));
console.log(`Built Phone Pen plugin only: ${output}`);
