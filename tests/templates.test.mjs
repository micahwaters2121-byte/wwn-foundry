import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import Handlebars from "handlebars";

function hbsFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return hbsFiles(path);
    return path.endsWith(".hbs") ? [path] : [];
  });
}

describe("templates", () => {
  for (const file of hbsFiles("templates")) {
    it(`${file} parses`, () => {
      expect(() => Handlebars.precompile(readFileSync(file, "utf8"))).not.toThrow();
    });
  }
});
