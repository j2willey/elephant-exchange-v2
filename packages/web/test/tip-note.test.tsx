import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { openApp, startServer } from "./harness.js";

describe("New Game", () => {
  it("goes straight to the form, with no tip note in the way", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com", { tipNoteRead: false });
    const user = userEvent.setup();
    openApp(host);

    await user.click(await screen.findByRole("button", { name: /new game/i }));

    expect(await screen.findByLabelText(/name of the game/i)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
