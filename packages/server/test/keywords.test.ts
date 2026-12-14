import { describe, expect, it } from "vitest";
import { keywordKey, keywordProblem } from "../src/keywords.js";
import { createServer } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";

const put = (body: unknown, cookie?: string) => ({ ...post(body, cookie), method: "PUT" });

function setup() {
  let now = new Date("2026-12-14T18:00:00Z");
  const { sent, mailer } = capturingMailer();
  const { app } = createServer({ dbPath: ":memory:", mailer, now: () => now, trustProxy: true });
  const advance = (days: number) => (now = new Date(now.getTime() + days * 24 * 60 * 60_000));
  async function host(email = "host@example.com") {
    const cookie = await signIn(app, sent, email);
    const res = await app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 } }, cookie));
    const { id } = (await res.json()) as { id: string };
    return { id, cookie };
  }
  const setKeyword = (id: string, keyword: string, cookie?: string) => app.request(`/api/games/${id}/keyword`, put({ keyword }, cookie));
  const find = (keyword: string, ip = "203.0.113.7") =>
    app.request(`/api/keywords/${encodeURIComponent(keyword)}`, { headers: { "x-forwarded-for": ip } });
  const shown = async (id: string) => (await (await app.request(`/api/games/${id}`)).json()) as { keyword: string };
  return { app, sent, advance, host, setKeyword, find, shown };
}

describe("Party keywords", () => {
  it("need at least 4 letters or numbers, and nothing odd", () => {
    expect(keywordKey(" Saklan ")).toBe("saklan");
    expect(keywordProblem("")).toBeNull();
    expect(keywordProblem("Saklan 2026")).toBeNull();
    expect(keywordProblem("abc")).toMatch(/at least 4/);
    expect(keywordProblem("a-b-c")).toMatch(/at least 4/);
    expect(keywordProblem("sack/lan")).toMatch(/letters and numbers/);
    expect(keywordProblem("x".repeat(25))).toMatch(/24/);
  });

  it("let a guest find the Game by typing its keyword exactly as the Host wrote it, capitals and all", async () => {
    const { host, setKeyword, find, shown } = setup();
    const { id, cookie } = await host();
    expect((await shown(id)).keyword).toBe("");

    const res = await setKeyword(id, " Saklan ", cookie);
    expect(res.status).toBe(200);
    expect((await shown(id)).keyword).toBe("Saklan");

    for (const typed of ["Saklan", " Saklan "]) {
      const found = await find(typed);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({ gameId: id });
    }
    for (const typed of ["saklan", "SAKLAN", "Sacklan", "Sak lan", "Sak-lan"]) expect((await find(typed)).status).toBe(404);
  });

  it("can be set only by the Host or a Co-host", async () => {
    const { sent, app, host, setKeyword } = setup();
    const { id } = await host();
    const guest = await signIn(app, sent, "guest@example.com");
    expect((await setKeyword(id, "Sacklan", guest)).status).toBe(403);
    expect((await setKeyword(id, "Sacklan")).status).toBe(401);
  });

  it("refuse one that's too short or odd, saying why", async () => {
    const { host, setKeyword } = setup();
    const { id, cookie } = await host();
    const res = await setKeyword(id, "Bob", cookie);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { message: string }).message).toMatch(/at least 4/);
  });

  it("are one live Game's at a time, and can't differ from another's only in capitals", async () => {
    const { host, setKeyword } = setup();
    const ann = await host("ann@example.com");
    const bob = await host("bob@example.com");
    expect((await setKeyword(ann.id, "Sacklan", ann.cookie)).status).toBe(200);

    const res = await setKeyword(bob.id, "SACKLAN", bob.cookie);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("Taken");

    // Ann changes hers, and the word is free again.
    expect((await setKeyword(ann.id, "Annfest", ann.cookie)).status).toBe(200);
    expect((await setKeyword(bob.id, "SACKLAN", bob.cookie)).status).toBe(200);
  });

  it("can be taken off, and then find nothing", async () => {
    const { host, setKeyword, find, shown } = setup();
    const { id, cookie } = await host();
    await setKeyword(id, "Sacklan", cookie);
    expect((await setKeyword(id, "", cookie)).status).toBe(200);
    expect((await shown(id)).keyword).toBe("");
    expect((await find("Sacklan")).status).toBe(404);
  });

  it("stop working once the Game ends, and the next party may use the word", async () => {
    const { app, host, setKeyword, find, shown } = setup();
    const ann = await host("ann@example.com");
    await setKeyword(ann.id, "Sacklan", ann.cookie);
    await app.request(`/api/games/${ann.id}/commands`, post({ type: "EndGame" }, ann.cookie));

    expect((await find("Sacklan")).status).toBe(404);
    expect((await shown(ann.id)).keyword).toBe("");
    expect((await setKeyword(ann.id, "Sacklan", ann.cookie)).status).toBe(409);

    const bob = await host("bob@example.com");
    expect((await setKeyword(bob.id, "Sacklan", bob.cookie)).status).toBe(200);
    expect(await (await find("Sacklan")).json()).toEqual({ gameId: bob.id });
  });

  it("run out 60 days after they're set, if the Game never ends", async () => {
    const { advance, host, setKeyword, find, shown } = setup();
    const ann = await host("ann@example.com");
    await setKeyword(ann.id, "Sacklan", ann.cookie);

    advance(59);
    let bob = await host("bob@example.com");
    expect((await find("Sacklan")).status).toBe(200);
    expect((await setKeyword(bob.id, "Sacklan", bob.cookie)).status).toBe(409);

    advance(2);
    bob = await host("bob@example.com");
    expect((await find("Sacklan")).status).toBe(404);
    expect((await setKeyword(bob.id, "Sacklan", bob.cookie)).status).toBe(200);
    expect(await (await find("Sacklan")).json()).toEqual({ gameId: bob.id });
    expect((await shown(ann.id)).keyword).toBe("");
  });

  it("slow down guessing: 30 wrong guesses an hour from one address, while right ones always work", async () => {
    const { host, setKeyword, find } = setup();
    const { id, cookie } = await host();
    await setKeyword(id, "Sacklan", cookie);

    for (let i = 0; i < 30; i++) expect((await find(`guess${i}`)).status).toBe(404);
    expect((await find("guess-more")).status).toBe(429);
    // Someone else at the party, on another network, isn't held up.
    expect((await find("Sacklan", "198.51.100.9")).status).toBe(200);
  });

  it("aren't offered on a demo Game, so a word isn't held by a made-up party", async () => {
    const { app, sent, setKeyword } = setup();
    const cookie = await signIn(app, sent, "ann@example.com");
    const res = await app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 }, demo: true }, cookie));
    const { id } = (await res.json()) as { id: string };
    expect((await setKeyword(id, "Sacklan", cookie)).status).toBe(409);
  });
});
