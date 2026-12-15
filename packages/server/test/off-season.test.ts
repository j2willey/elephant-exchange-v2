import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capturingMailer, post } from "./support.js";

const settings = { activeSlots: 1, maxSteals: 3 };

/** A server resting for the season (docs/off-season.md), with Jim as its admin and a mailer that records every send. */
function setup(offSeason = true) {
  const { sent, mailer } = capturingMailer();
  const server = createServer({ dbPath: ":memory:", mailer, adminEmails: ["jim@example.org"], offSeason });
  const { app } = server;
  const cookieOf = (res: Response) => res.headers.get("set-cookie")?.match(/^session=[^;]+/)?.[0];
  const startHost = async (cookie?: string) => {
    const res = await app.request("/api/off-season/host", post({}, cookie));
    return { res, cookie: cookieOf(res), body: (await res.json()) as { email: string; hostKey: string | null } };
  };
  const session = async (cookie: string) => (await (await app.request("/api/session", { headers: { cookie } })).json()) as { email: string; liteHost: boolean };
  return { ...server, sent, cookieOf, startHost, session };
}

describe("The off-season", () => {
  it("tells every page it's the off-season", async () => {
    expect(await (await setup().app.request("/api/site")).json()).toEqual({ offSeason: true });
    expect(await (await setup(false).app.request("/api/site")).json()).toEqual({ offSeason: false });
  });

  it("sends a sign-in link to nobody but an admin, and never through the mailer", async () => {
    const { app, sent } = setup();

    const guest = await app.request("/api/auth/link", post({ email: "ann@example.com" }));
    expect(guest.status).toBe(403);
    expect(await guest.json()).toEqual({ error: "offSeason" });

    // Jim's own link goes to the log only.
    expect((await app.request("/api/auth/link", post({ email: "Jim@example.org" }))).status).toBe(202);
    expect(sent).toEqual([]);
  });

  it("starts a lite Host at once, with no email, who can host a real Game", async () => {
    const { app, sent, startHost, session } = setup();

    const { res, cookie, body } = await startHost();

    expect(res.status).toBe(200);
    expect(body.email).toMatch(/@hosts\.invalid$/);
    expect(body.hostKey).toEqual(expect.any(String));
    expect(await session(cookie!)).toMatchObject({ email: body.email, liteHost: true });
    expect((await app.request("/api/games", post({ name: "Lodge swap", settings }, cookie))).status).toBe(201);
    expect(sent).toEqual([]);
  });

  it("makes every real Game host-entered, since nobody can sign in from a phone", async () => {
    const { app, startHost } = setup();
    const { cookie } = await startHost();

    const made = await app.request("/api/games", post({ name: "Lodge swap", rosterMode: "self", settings }, cookie));
    const { id } = (await made.json()) as { id: string };

    const rosterMode = async () => ((await (await app.request(`/api/games/${id}`)).json()) as { rosterMode: string }).rosterMode;
    expect(await rosterMode()).toBe("host");

    // Nor can it be switched to self sign-up afterwards.
    const patched = await app.request(`/api/games/${id}/options`, { method: "PATCH", headers: { "content-type": "application/json", cookie: cookie! }, body: JSON.stringify({ rosterMode: "self" }) });
    expect(patched.status).toBe(200);
    expect(await rosterMode()).toBe("host");
  });

  it("lets the Host key sign in another browser as the same Host, and nothing else", async () => {
    const { app, cookieOf, startHost, session } = setup();
    const { cookie, body } = await startHost();
    const made = await app.request("/api/games", post({ name: "Lodge swap", settings }, cookie));
    const { id } = (await made.json()) as { id: string };

    const opened = await app.request("/api/off-season/host-key", post({ key: body.hostKey }));
    expect(opened.status).toBe(200);
    const phone = cookieOf(opened)!;
    expect((await session(phone)).email).toBe(body.email);
    const mine = (await (await app.request("/api/games", { headers: { cookie: phone } })).json()) as { id: string }[];
    expect(mine.map((g) => g.id)).toEqual([id]);

    // Signing out on the phone leaves the key working.
    await app.request("/api/auth/sign-out", post({}, phone));
    expect((await app.request("/api/off-season/host-key", post({ key: body.hostKey }))).status).toBe(200);

    expect((await app.request("/api/off-season/host-key", post({ key: "not-a-key" }))).status).toBe(401);
  });

  it("never turns an ordinary session into a Host key", async () => {
    const { app } = setup();
    const visitor = await app.request("/api/demo/visitor", post({}));
    const { email } = (await visitor.json()) as { email: string };
    // A visitor's cookie value is a session token, but not a lite Host's: it opens nothing.
    const token = visitor.headers.get("set-cookie")!.match(/^session=([^;]+)/)![1]!;
    expect(email).toMatch(/visitors\.invalid$/);
    expect((await app.request("/api/off-season/host-key", post({ key: token }))).status).toBe(401);
  });

  it("keeps someone already signed in as themselves, with no Host key", async () => {
    const { startHost } = setup();
    const first = await startHost();

    const again = await startHost(first.cookie);

    expect(again.body).toEqual({ email: first.body.email, hostKey: null });
  });

  it("has no lite Host to start in season", async () => {
    expect((await setup(false).startHost()).res.status).toBe(404);
  });

  it("emails no invitations, and keeps contact messages for the Feedback page without emailing them", async () => {
    const { app, sent, startHost } = setup();
    const { cookie } = await startHost();
    const made = await app.request("/api/games", post({ name: "Lodge swap", settings }, cookie));
    const { id } = (await made.json()) as { id: string };
    await app.request(`/api/games/${id}/commands`, post({ type: "AddPlayer", playerId: "ann", name: "Ann" }, cookie));

    const invited = await app.request(`/api/games/${id}/invitations`, post({}, cookie));
    expect(invited.status).toBe(503);
    expect((await app.request("/api/contact", post({ message: "Can we use it in March?" }))).status).toBe(204);
    expect(sent).toEqual([]);
  });

  it("stops a lite Host from hosting once the season is back", async () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "off-season-")), "elephant.db");
    const off = createServer({ dbPath, offSeason: true });
    const res = await off.app.request("/api/off-season/host", post({}));
    const cookie = res.headers.get("set-cookie")!.match(/^session=[^;]+/)![0];

    const inSeason = createServer({ dbPath });
    const made = await inSeason.app.request("/api/games", post({ name: "Lodge swap", settings }, cookie));

    expect(made.status).toBe(403);
    expect(await made.json()).toEqual({ error: "signInToHost" });
  });
});
