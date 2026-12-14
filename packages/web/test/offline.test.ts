import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMAND_TIMEOUT_MS, createApi } from "../src/api.js";

afterEach(() => vi.useRealTimers());

describe("A guest's Post, Reaction or check-in that can't reach the server", () => {
  const api = createApi(() => Promise.reject(new TypeError("Failed to fetch")));
  it("says offline rather than throwing", async () => {
    expect(await api.post("g", { text: "hi" })).toBe("offline");
    expect(await api.post("g", { text: "", photo: new Blob(["x"]) })).toBe("offline");
    expect(await api.react("g", "p", "😂", true)).toBe(false);
    expect(await api.vote("g", "gift")).toBeUndefined();
    expect(await api.checkIn("g", true)).toMatchObject({ ok: false, code: "Unreachable" });
  });
});

describe("A Host's change that can't reach the server", () => {
  it("comes back Unreachable, not as an error nobody sees, when the network is gone", async () => {
    const api = createApi(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await api.command("g", { type: "Undo" })).toMatchObject({ ok: false, code: "Unreachable", message: expect.stringMatching(/not saved/i) });
  });

  it("gives up on a request that hangs (a hotspot that dropped), rather than waiting for ever", async () => {
    vi.useFakeTimers();
    const api = createApi(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const result = api.command("g", { type: "Undo" });
    await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS);
    expect(await result).toMatchObject({ ok: false, code: "Unreachable" });
  });
});
