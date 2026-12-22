import { describe, expect, it, vi } from "vitest";

describe("lead window", () => {
  it("leads until it asks for the lock, then only once the lock is granted", async () => {
    vi.resetModules();
    let grant;
    vi.stubGlobal("navigator", { locks: { request: (name, cb) => { grant = cb; return new Promise(() => {}); } } });
    vi.stubGlobal("game", { user: { isActiveGM: true }, userId: "u1", world: { id: "w" } });
    const { claimLeadWindow, isLeadGM } = await import("../module/lead-window.mjs");
    expect(isLeadGM()).toBe(true);
    claimLeadWindow();
    expect(isLeadGM()).toBe(false);
    grant();
    expect(isLeadGM()).toBe(true);
    game.user.isActiveGM = false;
    expect(isLeadGM()).toBe(false);
    vi.unstubAllGlobals();
  });
});
