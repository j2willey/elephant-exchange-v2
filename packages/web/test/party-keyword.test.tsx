import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { browser, openApp, startServer } from "./harness.js";

const options = { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 };

describe("The party keyword in a Game's settings", () => {
  it("lets the Host set one, and says so when another party already has it", async () => {
    const { signedIn } = await startServer();
    const ann = await signedIn("ann@example.com");
    const theirs = await ann.createGame({ name: "Ann's swap", options });
    await ann.setKeyword(theirs, "Sacklan");
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options });
    const user = userEvent.setup();

    openApp(host, `/games/${id}/settings`);
    const box = await screen.findByRole("region", { name: /party keyword/i });
    const field = within(box).getByLabelText(/keyword/i);

    await user.type(field, "sack-lan");
    await user.click(within(box).getByRole("button", { name: /save keyword/i }));
    expect(await within(box).findByRole("alert")).toHaveTextContent(/another party is using that keyword/i);

    await user.clear(field);
    await user.type(field, "Sacklan 2026");
    await user.click(within(box).getByRole("button", { name: /save keyword/i }));
    expect(await within(box).findByRole("status")).toHaveTextContent(/saved/i);
    expect((await host.game(id))?.keyword).toBe("Sacklan 2026");
  });

  it("shows on the big screen's QR code, for anyone who can't scan", async () => {
    const { origin, signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options });
    await host.setKeyword(id, "Sacklan");

    openApp(browser(origin), `/games/${id}/screen`);
    const join = await screen.findByRole("region", { name: /^join$/i });
    expect(join).toHaveTextContent(/can't scan\? go to .+ and type sacklan/i);
  });
});
