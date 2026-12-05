import { describe, expect, it, vi } from "vitest";

describe("A demo visitor's page reporting how it's used", () => {
  it("reports once it's told the browser is a demo visitor, even with nothing yet, and ignores events made by a script", async () => {
    vi.resetModules();
    const { watchSignals, reportSignals } = await import("../src/signals.js");
    watchSignals(window);
    // Made by the page's own script (or a bot's), not by a person's hand: not counted.
    window.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    const sent = vi.fn();
    reportSignals(sent);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ webdriver: false, taps: 0, keys: 0, mouseTaps: 0 }));

    // Nothing new: nothing more to say when the page is put away.
    window.dispatchEvent(new Event("pagehide"));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("says nothing until the browser is known to be a demo visitor", async () => {
    vi.resetModules();
    const { watchSignals } = await import("../src/signals.js");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    watchSignals(window);
    window.dispatchEvent(new Event("pagehide"));
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
