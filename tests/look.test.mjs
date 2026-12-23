import { describe, expect, it } from "vitest";
import { bannerUrl } from "../module/look.mjs";

const route = p => `/table/${p}`;
describe("bannerUrl", () => {
  it("makes a data path absolute, with the server's route prefix", () => {
    expect(bannerUrl("worlds/test/my banner.webp", "https://example.test/table/game", route)).toBe('url("https://example.test/table/worlds/test/my%20banner.webp")');
  });
  it("keeps a web address", () => {
    expect(bannerUrl("https://cdn.example.test/a.png", "https://example.test/game", route)).toBe('url("https://cdn.example.test/a.png")');
  });
  it("can't be used to leave the url()", () => {
    expect(bannerUrl('a.png") red; x: url("b', "https://example.test/game", route)).not.toMatch(/url\(".*".*"\)/);
  });
});
