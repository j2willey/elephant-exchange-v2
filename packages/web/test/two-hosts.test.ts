import { describe, expect, it } from "vitest";
import { plainWords } from "../src/GamePage.js";

describe("What a Host sees when another Host's entry got there first", () => {
  it("says the Player isn't up any more, by name, when their Turn was just recorded", () => {
    expect(plainWords({ ok: false, code: "NotActive", message: "It isn't this Player's Turn" }, "Ann")).toBe(
      "Not saved: Ann isn't up any more. Someone else may have just recorded their turn: check the lists, which show the latest.",
    );
  });

  it("says what changed, and that the lists show the latest", () => {
    expect(plainWords({ ok: false, code: "Changed", message: "Someone else just changed this: Mug is now with Bob" })).toBe(
      "Not saved: Someone else just changed this: Mug is now with Bob. The lists now show the latest.",
    );
  });

  it("leaves other refusals in the rules' own words", () => {
    expect(plainWords({ ok: false, code: "NotActive", message: "Ann isn't up or on deck any more" }, "Ann")).toBe("Ann isn't up or on deck any more.");
  });
});
