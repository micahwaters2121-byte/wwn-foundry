/**
 * Builds dist/ for a release.
 * Usage: node scripts/build.mjs [version]
 * With a version (e.g. 0.1.0 or v0.1.0) the manifest's version is set and its
 * download URL points at that tag's system.zip, so each release installs itself.
 * Stylesheets are renamed with the version (styles/wwn-0.1.0.css) so browsers and
 * the Cloudflare tunnel can't keep serving the previous release's CSS.
 */
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";

const REPO = "micahwaters2121-byte/wwn-foundry";
const INCLUDE = ["module", "templates", "styles", "fonts", "assets", "lang", "packs", "LICENSE", "README.md"];

const version = (process.argv[2] ?? "").replace(/^v/, "");
const manifest = JSON.parse(await readFile("system.json", "utf8"));

if (version) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) {
    throw new Error(`Not a semantic version: ${version}`);
  }
  manifest.version = version;
  manifest.download = `https://github.com/${REPO}/releases/download/v${version}/system.zip`;
}

await rm("dist", { recursive: true, force: true });
await mkdir("dist/wwn-auto", { recursive: true });
for (const entry of INCLUDE) {
  await cp(entry, `dist/wwn-auto/${entry}`, { recursive: true });
}
if (version) {
  const styles = [];
  for (const path of manifest.styles ?? []) {
    const versioned = path.replace(/\.css$/, `-${version}.css`);
    await rename(`dist/wwn-auto/${path}`, `dist/wwn-auto/${versioned}`);
    styles.push(versioned);
  }
  manifest.styles = styles;
}
const json = `${JSON.stringify(manifest, null, 2)}\n`;
await writeFile("dist/wwn-auto/system.json", json);
await writeFile("dist/system.json", json);
console.log(`Built wwn-auto ${manifest.version} into dist/`);
