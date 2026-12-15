import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { drawInOrder, openApp, startServer } from "./harness.js";

afterEach(() => sessionStorage.clear());

async function hosting(rosterMode: "host" | "self" = "host") {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Gift exchange", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode } });
  return { ...server, host, id, user: userEvent.setup() };
}

describe("A Host's guest view", () => {
  it("switches the console to a guest's phone, and back", async () => {
    const { host, id, user } = await hosting();
    for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name, name });
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /guest view/i }));
    expect(await screen.findByRole("region", { name: /guest view/i })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Game" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: /who's up/i })).toHaveTextContent(/up now: ann/i);
    expect(screen.queryByText(/^host console$/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /back to host console/i }));
    expect(await screen.findByText(/^host console$/i)).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Game" })).not.toBeInTheDocument();
  });

  it("stays on the guest view after a reload in the same tab", async () => {
    const { host, id, user } = await hosting();
    const first = openApp(host, `/games/${id}`);
    await user.click(await screen.findByRole("button", { name: /guest view/i }));
    await screen.findByRole("region", { name: /guest view/i });
    first.unmount();

    openApp(host, `/games/${id}`);
    expect(await screen.findByRole("region", { name: /guest view/i })).toBeInTheDocument();
  });

  it("works for a Host who is also a Player: their own turn, on their You tab", async () => {
    const { host, id, user } = await hosting("self");
    const joined = await host.join(id, "Hal");
    if (!joined.ok) throw new Error(joined.message);
    await host.command(id, { type: "AddPlayer", playerId: "bob", name: "Bob" });
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /guest view/i }));
    expect(await screen.findByRole("status", { name: /your turn/i })).toHaveTextContent(/it's your turn/i);
    await user.click(screen.getByRole("tab", { name: /^players$/i }));
    expect(await screen.findByText(/you're playing as hal/i)).toBeInTheDocument();
    // The Host's tools stay on the console: no Remove or Rename beside the names, as on any guest's phone.
    await waitFor(() => expect(screen.queryByRole("button", { name: /rename/i })).not.toBeInTheDocument());
  });
});
