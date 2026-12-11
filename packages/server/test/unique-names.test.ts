import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";

type Game = { players: { id: string; name: string }[]; me: { playerId: string } | null; myName: { name: string | null; pending: string | null } | null };
type Refused = { code: string; message: string };

/** A Game where the Host typed in Jim and Gus is watching. Self sign-up unless `rosterMode` says otherwise. */
async function setup({ rosterMode = "self", approveNames = false }: { rosterMode?: "self" | "host"; approveNames?: boolean } = {}) {
  const { sent, mailer } = capturingMailer();
  const { app } = createServer({ dbPath: ":memory:", mailer });
  const host = await signIn(app, sent, "host@example.com");
  const created = await app.request("/api/games", post({ rosterMode, approveNames, settings: { activeSlots: 1, maxSteals: 3 } }, host));
  const { id } = (await created.json()) as { id: string };
  const as = (email: string) => signIn(app, sent, email);
  const add = (name: string, playerId: string = crypto.randomUUID()) => app.request(`/api/games/${id}/commands`, post({ type: "AddPlayer", playerId, name }, host));
  await add("Jim", "jim");
  const gus = await as("gus@example.com");
  await app.request(`/api/games/${id}/me/name`, post({ name: "Gus" }, gus));
  const game = async (cookie = host) => (await (await app.request(`/api/games/${id}`, { headers: { cookie } })).json()) as Game;
  const names = async () => (await game()).players.map((p) => p.name);
  return { app, id, host, gus, as, add, game, names };
}

describe("Names must differ, as the Host calls them out", () => {
  it("refuses a second Jim from the Host, whatever the case or spacing, and takes Jim W.", async () => {
    const { add, names } = await setup();
    for (const twin of ["Jim", "jim", " JIM ", "Jím"]) {
      const res = await add(twin);
      expect(res.status).toBe(409);
      const body = (await res.json()) as Refused;
      expect(body.code).toBe("NameTaken");
      expect(body.message).toMatch(/^There's already a Jim playing\. To tell them apart, add a last initial, like .+ W\.$/);
    }
    expect((await add("Jim W.")).status).toBe(200);
    // "Jim W" is "Jim W." to the ear; a fuller last name tells them apart.
    const again = (await (await add("Jim W")).json()) as Refused;
    expect(again.message).toBe("There's already a Jim W. playing. To tell them apart, use more of the last name.");
    expect(await names()).toEqual(["Jim", "Jim W."]);
  });

  it("counts a Guest's name too: the Host can't type in a second Gus, and nobody else can call themselves Gus", async () => {
    const { app, id, add, as, gus } = await setup();
    const res = await add("gus");
    expect(res.status).toBe(409);
    expect(((await res.json()) as Refused).message).toMatch(/already a Gus in this Game, watching/);

    const other = await as("other@example.com");
    const mine = await app.request(`/api/games/${id}/me/name`, post({ name: "Gus" }, other));
    expect(mine.status).toBe(409);
    expect(((await mine.json()) as Refused).message).toBe("Someone here already goes by Gus. To tell you apart, add a last initial, like Gus W.");
    // Posting under it is refused too, and nothing goes up.
    const posted = await app.request(`/api/games/${id}/posts`, post({ text: "Hi", name: "GUS" }, other));
    expect(posted.status).toBe(409);
    // Gus himself can change his own name's case, or keep it.
    expect((await app.request(`/api/games/${id}/me/name`, post({ name: "gus" }, gus))).status).toBe(204);
  });

  it("tells someone signing up as a Player the Host already typed in how to become them", async () => {
    const { app, id, as, game } = await setup();
    const jim = await as("jim@example.com");
    const res = await app.request(`/api/games/${id}/join`, post({ name: "Jim" }, jim));
    expect(res.status).toBe(409);
    expect(((await res.json()) as Refused).message).toBe(
      "There's already a Jim playing. If that's you, ask the Host to add your email. If not, add a last initial, like Jim W.",
    );
    expect((await game(jim)).me).toBeNull();
    expect((await app.request(`/api/games/${id}/join`, post({ name: "Jim B" }, jim))).status).toBe(200);
  });

  it("refuses a rename to someone else's name, and lets a Player keep theirs with new capitals", async () => {
    const { app, id, host, add, names } = await setup();
    await add("Ann", "ann");
    const rename = (body: unknown) => app.request(`/api/games/${id}/names`, post(body, host));
    const res = await rename({ playerId: "ann", name: "jim", locked: false });
    expect(res.status).toBe(409);
    expect(((await res.json()) as Refused).code).toBe("NameTaken");
    expect((await rename({ playerId: "ann", name: "ANN", locked: false })).status).toBe(204);
    expect(await names()).toEqual(["Jim", "ANN"]);
  });

  it("under Approve names, refuses a name someone else has or is waiting for, and won't approve one taken since", async () => {
    const { app, id, host, as, add } = await setup({ approveNames: true });
    const ann = await as("ann@example.com");
    expect((await app.request(`/api/games/${id}/me/name`, post({ name: "Jim" }, ann))).status).toBe(409);
    expect((await app.request(`/api/games/${id}/me/name`, post({ name: "Ann" }, ann))).status).toBe(202);
    // Ann is waiting for her name: the Host can't give it to someone else meanwhile.
    expect((await add("ann")).status).toBe(409);

    const waiting = ((await (await app.request(`/api/games/${id}/names/pending`, { headers: { cookie: host } })).json()) as { pending: { key: string }[] }).pending;
    expect((await app.request(`/api/games/${id}/names/approve`, post({ key: waiting[0]!.key }, host))).status).toBe(204);
  });
});

describe("The waiting room and unique names", () => {
  it("won't let a Guest ask to play under a Player's name", async () => {
    const { app, id, as } = await setup({ rosterMode: "host" });
    const jim = await as("jim2@example.com");
    const res = await app.request(`/api/games/${id}/ask-to-play`, post({ name: "Jim" }, jim));
    expect(res.status).toBe(409);
    expect(((await res.json()) as Refused).message).toMatch(/If that's you, ask the Host to add your email/);
  });

  it("lets someone in under the name the Host renamed them to in the waiting room", async () => {
    const { app, id, host, as, names } = await setup({ rosterMode: "host" });
    const eve = await as("eve@example.com");
    expect((await app.request(`/api/games/${id}/ask-to-play`, post({ name: "Eve" }, eve))).status).toBe(204);
    const asking = async () =>
      ((await (await app.request(`/api/games/${id}/asking`, { headers: { cookie: host } })).json()) as { asking: { key: string; name: string; clash: string | null }[] }).asking;
    const [request] = await asking();
    expect(request).toMatchObject({ name: "Eve", clash: null });
    expect((await app.request(`/api/games/${id}/names`, post({ key: request!.key, name: "Eve K.", locked: false }, host))).status).toBe(204);
    expect((await asking())[0]).toMatchObject({ name: "Eve K." });

    const all = await app.request(`/api/games/${id}/asking/all`, post({}, host));
    expect(await all.json()).toEqual({ added: 1, stayed: [] });
    expect(await names()).toEqual(["Jim", "Eve K."]);
  });
});
