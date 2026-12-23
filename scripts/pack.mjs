// Stage a release folder that can be copied straight into the LearnHarness
// plugins directory: <plugins>/<plugin-id>/dist/...
// LearnHarness requires the manifest inside dist/, not at the plugin folder
// root, and the folder name must match the manifest id.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
const id = manifest.id;
const release = path.join(root, "..", `${id}-${manifest.version}`);
const target = path.join(release, id, "dist");

const refused = (name) => name === "data" || name === "node_modules" || name === ".git" ||
  /^(?:\.env(?:\..*)?|auth\.json|.*-credentials\.json.*)$/.test(name);
function copy(directory, destination, prefix) {
  fs.mkdirSync(destination, { recursive: true });
  for (const name of fs.readdirSync(directory).sort()) {
    const source = path.join(directory, name);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw new Error(`Refusing symlink in dist: ${source}`);
    if (refused(name)) throw new Error(`Refusing non-distributable entry: ${source}`);
    const output = path.join(destination, name);
    if (stat.isDirectory()) copy(source, output, `${prefix}${name}/`);
    else if (stat.isFile()) { fs.copyFileSync(source, output); console.log(`  ${prefix}${name}  ${stat.size}`); }
    else throw new Error(`Refusing non-regular file in dist: ${source}`);
  }
}
if (fs.lstatSync(dist, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Refusing symlinked dist");
fs.rmSync(release, { recursive: true, force: true });
console.log(`Staging ${path.basename(release)}/${id}/dist`);
copy(dist, target, "");
console.log(`Copy the folder "${id}" from ${path.basename(release)} into the LearnHarness plugins directory (result: <plugins>/${id}/dist/manifest.json).`);
