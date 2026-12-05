import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { reminderCalendar } from "../src/RemindMe.js";
import { browser, openApp, startServer } from "./harness.js";

beforeEach(() => localStorage.clear());

const unfold = (ics: string) => ics.replace(/\r\n /g, "");

describe("Remind me: the three tips on the Host's calendar", () => {
  it("before a Game exists: set it up 5 days ahead, and open check-in on the day", () => {
    const ics = reminderCalendar({ party: "2026-12-19", today: "2026-12-05", origin: "https://elephantexchange.app" });
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const flat = unfold(ics);
    expect(flat.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(flat).toContain("DTSTART;VALUE=DATE:20261214");
    expect(flat).toContain("SUMMARY:Set up the gift swap Game");
    expect(flat).toContain("https://elephantexchange.app/login?host");
    expect(flat).toMatch(/Optional: pick up 2 to 5 extra gifts/);
    expect(flat).toContain("DTSTART;VALUE=DATE:20261219");
    expect(flat).toContain("DTEND;VALUE=DATE:20261220");
    expect(flat).toContain("SUMMARY:Gift swap: open check-in as people arrive");
  });

  it("a party only days away: the setup reminder is today; a party today: only the day's", () => {
    const soon = unfold(reminderCalendar({ party: "2026-12-07", today: "2026-12-05", origin: "https://x.test" }));
    expect(soon).toContain("DTSTART;VALUE=DATE:20261205");
    const today = unfold(reminderCalendar({ party: "2026-12-05", today: "2026-12-05", origin: "https://x.test" }));
    expect(today.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(today).not.toContain("Set up the gift swap Game");
  });

  it("for a Game made for later: the day's reminder, with the Game's name and link", () => {
    const flat = unfold(reminderCalendar({ party: "2026-12-19", today: "2026-12-05", origin: "https://x.test", game: { id: "g1", name: "Office swap; 3rd floor" } }));
    expect(flat.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(flat).toContain("SUMMARY:Office swap\\; 3rd floor: open check-in as people arrive");
    expect(flat).toContain("https://x.test/games/g1");
  });

  it("is offered under the tips in the Host's Guide, and on a later Game's console", async () => {
    const { origin, signedIn } = await startServer();
    openApp(browser(origin), "/guide");
    const guide = (await screen.findByRole("heading", { name: /before the party/i })).closest("section")!;
    const remind = within(guide).getByRole("group", { name: /remind me/i });
    const button = within(remind).getByRole("button", { name: /add reminders to my calendar/i });
    expect(button).toBeDisabled();
    await userEvent.setup().type(within(remind).getByLabelText(/when's the party/i), "2099-12-19");
    expect(button).toBeEnabled();

    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", later: true, options: { ...RECOMMENDED_OPTIONS } });
    openApp(host, `/games/${id}`);
    const card = await screen.findByRole("region", { name: /before the party/i });
    expect(within(card).getByRole("group", { name: /remind me/i })).toHaveTextContent(/with this game's link/i);
  });
});
