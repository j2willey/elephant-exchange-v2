import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";

type Counter = { games: number; steals: number; players: number };
type FrontPage = { counter: Counter | null; testimonials: { quote: string }[] };
type Admin = { counter: { on: boolean; figures: Counter }; testimonials: { on: boolean; published: number } };

async function setup() {
  let ms = Date.UTC(2026, 11, 13, 19, 0, 0);
  const { sent, mailer } = capturingMailer();
  const { app } = createServer({ dbPath: ":memory:", mailer, now: () => new Date(ms), adminEmails: ["boss@willey.test"], draw: (waiting) => waiting[0]! });
  const as = (email: string) => signIn(app, sent, email);
  const boss = await as("boss@willey.test");
  const minutes = (n: number) => (ms += n * 60_000);
  const send = (id: string, cookie: string, cmd: unknown) => app.request(`/api/games/${id}/commands`, post(cmd, cookie));
  const active = async (id: string, cookie: string) =>
    ((await (await app.request(`/api/games/${id}`, { headers: { cookie } })).json()) as { active: string[] }).active[0]!;

  /** A party of `players`: everyone opens a Gift, the second one up steals the first Gift instead; then it ends. */
  async function party(cookie: string, name: string, { players = 4, end = true, extra = {} as Record<string, unknown> } = {}) {
    const id = ((await (await app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 }, name, ...extra }, cookie))).json()) as { id: string }).id;
    for (let i = 0; i < players; i++) await send(id, cookie, { type: "AddPlayer", playerId: `p${i}`, name: `P${i}` });
    await send(id, cookie, { type: "StartGame" });
    for (let i = 0; i < players; i++) {
      minutes(1);
      await send(id, cookie, { type: "OpenGift", playerId: await active(id, cookie), giftId: `g${i}`, name: `Gift ${i}` });
      if (i === 0) {
        minutes(1);
        await send(id, cookie, { type: "Steal", playerId: await active(id, cookie), giftId: "g0" });
      }
    }
    if (end) await send(id, cookie, { type: "EndGame" });
    return id;
  }

  const shown = async () => (await (await app.request("/api/front-page")).json()) as FrontPage;
  const admin = async () => (await (await app.request("/api/admin/front-page", { headers: { cookie: boss } })).json()) as Admin;
  const turn = (name: string, on: boolean, cookie = boss) => app.request("/api/admin/front-page", post({ name, on }, cookie));
  return { app, as, boss, minutes, party, shown, admin, turn };
}

describe("The front page's swap counter", () => {
  it("is hidden until the admin switches it on, and hidden again when switched off", async () => {
    const { as, party, shown, admin, turn } = await setup();
    await party(await as("ann@willey.test"), "Office party");

    expect(await shown()).toEqual({ counter: null, testimonials: [] });
    expect(await admin()).toMatchObject({ counter: { on: false, figures: { games: 1 } }, testimonials: { on: false } });

    expect((await turn("counter", true)).status).toBe(200);
    expect((await shown()).counter).toEqual({ games: 1, steals: 1, players: 4 });
    expect((await turn("counter", false)).status).toBe(200);
    expect((await shown()).counter).toBeNull();
  });

  it("counts only real parties played to the end: no demos, tests, try-outs, unfinished or excluded Games", async () => {
    const { app, as, boss, party, shown, turn } = await setup();
    const ann = await as("ann@willey.test");
    await party(ann, "Real party", { players: 6 });
    await party(ann, "Second party", { players: 5 });
    await party(ann, "Demo", { players: 8, extra: { demo: true } });
    await party(await as("smoke-1@example.com"), "Smoke");
    await party(ann, "Two of us", { players: 2 });
    await party(ann, "Still going", { end: false });
    const trial = await party(ann, "Jim's trial");
    await app.request(`/api/admin/stats/games/${trial}`, post({ excluded: true }, boss));

    await turn("counter", true);
    expect((await shown()).counter).toEqual({ games: 2, steals: 2, players: 11 });
  });

  it("can be switched only by the admin", async () => {
    const { as, turn, app } = await setup();
    const ann = await as("ann@willey.test");
    expect((await turn("counter", true, ann)).status).toBe(404);
    expect((await app.request("/api/admin/front-page", { headers: { cookie: ann } })).status).toBe(404);
    expect((await turn("fireworks", true)).status).toBe(400);
  });
});

describe("The front page's testimonials", () => {
  it("show published quotes only once the admin switches them on", async () => {
    const { app, as, boss, minutes, party, shown, admin, turn } = await setup();
    const ann = await as("ann@willey.test");
    const id = await party(ann, "Office party");
    minutes(1);
    await app.request(`/api/games/${id}/feedback`, post({ rating: 5, comment: "Our best swap yet", quoteOk: true, quoteName: "Ann" }, ann));
    const items = ((await (await app.request("/api/admin/feedback", { headers: { cookie: boss } })).json()) as { items: { id: string }[] }).items;
    await app.request(`/api/admin/feedback/${items[0]!.id}/published`, post({ published: true }, boss));

    expect((await shown()).testimonials).toEqual([]);
    expect(await (await app.request("/api/testimonials")).json()).toEqual([]);
    expect((await admin()).testimonials).toEqual({ on: false, published: 1 });

    await turn("testimonials", true);
    expect((await shown()).testimonials).toMatchObject([{ quote: "Our best swap yet", name: "Ann" }]);
    expect((await shown()).counter).toBeNull(); // each switch is its own
  });
});
