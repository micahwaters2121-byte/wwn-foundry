import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// Assigning to these throws in Foundry, because ApplicationV2 only defines getters for them.
const READ_ONLY = ["form", "state", "element", "classList", "id", "title", "window", "rendered", "hasFrame", "minimized"];

it("no app assigns to ApplicationV2's read-only properties", () => {
  const files = readdirSync("module", { recursive: true }).filter(f => f.endsWith(".mjs"));
  const apps = files.filter(f => readFileSync(`module/${f}`, "utf8").includes("ApplicationMixin("));
  const bad = apps.filter(f => new RegExp(`this\\.(${READ_ONLY.join("|")}) \\??\\??= `).test(readFileSync(`module/${f}`, "utf8")));
  expect(apps.length).toBeGreaterThan(0);
  expect(bad).toEqual([]);
});
