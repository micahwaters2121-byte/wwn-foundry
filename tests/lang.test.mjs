import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const langFiles = readdirSync("lang").filter(n => n.endsWith(".json")).map(n => JSON.parse(readFileSync(join("lang", n), "utf8")));
const lang = Object.assign({}, ...langFiles);

function files(dir, ext) {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : p.endsWith(ext) ? [p] : [];
  });
}

describe("lang/en.json", () => {
  it("has every literal WWN key used in templates and code", () => {
    const used = new Set();
    for (const f of [...files("templates", ".hbs"), ...files("module", ".mjs")]) {
      for (const [, key] of readFileSync(f, "utf8").matchAll(/["'](WWN\.[A-Za-z0-9.]+[A-Za-z0-9])["']/g)) used.add(key);
    }
    const missing = [...used].filter(k => !(k in lang) && !Object.keys(lang).some(l => l.startsWith(`${k}.`)));
    expect(missing).toEqual([]);
  });

  it("never uses a key as both a label and a group (Foundry rejects the file)", () => {
    const keys = Object.keys(lang);
    const clashes = keys.filter(k => keys.some(other => other.startsWith(`${k}.`)));
    expect(clashes).toEqual([]);
  });
});
