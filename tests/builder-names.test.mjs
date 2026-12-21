import { describe, expect, it } from "vitest";
import { givenTableFor, groupNameTables } from "../module/builder/names.mjs";

describe("builder name tables", () => {
  const entries = [
    { uuid: "a", flag: { culture: "Thur", kind: "male" } },
    { uuid: "b", flag: { culture: "Thur", kind: "female" } },
    { uuid: "c", flag: { culture: "Ka-Adun", kind: "male" } },
    { uuid: "d", flag: { culture: "Ka-Adun", kind: "family" } },
    { uuid: "e", flag: { culture: "Only Family", kind: "family" } },
    { uuid: "f" }
  ];
  it("groups by culture and skips cultures with no given names", () => {
    expect(groupNameTables(entries)).toEqual([
      { culture: "Ka-Adun", male: "c", family: "d" },
      { culture: "Thur", male: "a", female: "b" }
    ]);
  });
  it("picks a given-name table", () => {
    const thur = { male: "a", female: "b" };
    expect(givenTableFor(thur, "female")).toBe("b");
    expect(givenTableFor(thur, "any", () => 0.9)).toBe("b");
    expect(givenTableFor({ male: "c" }, "female")).toBe("c");
  });
});
