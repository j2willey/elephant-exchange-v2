import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseOverflowUrl, parsePeerUrls } from "../src/overflow.js";
import { createServer, type ServerOptions } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";

const PARTY2 = "https://party2.elephantexchange.app";

/** A server with its web app's page (as on the droplet), and a signed-in Host. */
async function started(options: Partial<ServerOptions> = {}) {
  const { sent, mailer } = capturingMailer();
  const webRoot = mkdtempSync(join(tmpdir(), "overflow-web-"));
  writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Elephant Exchange</title>");
  const server = createServer({ dbPath: ":memory:", mailer, webRoot, ...options });
  const host = await signIn(server.app, sent, "host@example.com");
  const create = () => server.app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 } }, host));
  return { app: server.app, create };
}

// A break-glass second droplet (SERVER_TAG=b at party2...) for a December rush: both settings are optional, and
// with neither set nothing changes.
describe("An overflow server", () => {
  describe("when this one is too busy for another party", () => {
    it("points new Games and demo visitors to the overflow server, if there is one", async () => {
      const { app, create } = await started({ overload: { maxScreens: 0 }, overflowUrl: PARTY2 });
      const game = await create();
      expect(game.status).toBe(503);
      expect(await game.json()).toEqual({ error: "busy", overflowUrl: PARTY2 });
      const demo = await app.request("/api/demo/visitor", { method: "POST" });
      expect(demo.status).toBe(503);
      expect(await demo.json()).toEqual({ error: "busy", overflowUrl: PARTY2 });
    });

    it("says only that it's busy when there's none", async () => {
      const { app, create } = await started({ overload: { maxScreens: 0 } });
      expect(await (await create()).json()).toEqual({ error: "busy" });
      expect(await (await app.request("/api/demo/visitor", { method: "POST" })).json()).toEqual({ error: "busy" });
    });
  });

  describe("sends a Game held by a peer server there", () => {
    const peers = { serverTag: "a", peerUrls: { b: PARTY2 } };

    it("redirects its pages, keeping the rest of the address", async () => {
      const { app } = await started(peers);
      const page = await app.request("/games/b.abc");
      expect(page.status).toBe(302);
      expect(page.headers.get("location")).toBe(`${PARTY2}/games/b.abc`);
      const screen = await app.request("/games/b.abc/screen?ref=qr");
      expect(screen.status).toBe(302);
      expect(screen.headers.get("location")).toBe(`${PARTY2}/games/b.abc/screen?ref=qr`);
    });

    it("tells the app where it is when asked for it by id", async () => {
      const { app } = await started(peers);
      const res = await app.request("/api/games/b.abc");
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Game not found", redirect: `${PARTY2}/games/b.abc` });
    });

    it("leaves this server's own Games, and unknown tags, alone", async () => {
      const { app, create } = await started(peers);
      const { id } = (await (await create()).json()) as { id: string };
      expect((await app.request(`/api/games/${id}`)).status).toBe(200);
      expect((await app.request(`/games/${id}`)).status).toBe(200);

      for (const missing of ["a.nope", "c.abc", "nodot"]) {
        const res = await app.request(`/api/games/${missing}`);
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "Game not found" });
        expect((await app.request(`/games/${missing}`)).status).toBe(200); // the app's page, which says it's not found
      }
    });

    it("never sends a Game to itself, even if listed as its own peer", async () => {
      const { app } = await started({ serverTag: "b", peerUrls: { b: PARTY2 } });
      expect((await app.request("/games/b.abc")).status).toBe(200);
      expect(await (await app.request("/api/games/b.abc")).json()).toEqual({ error: "Game not found" });
    });

    it("does nothing of the kind with no peers set", async () => {
      const { app } = await started();
      expect((await app.request("/games/b.abc")).status).toBe(200);
      expect(await (await app.request("/api/games/b.abc")).json()).toEqual({ error: "Game not found" });
    });
  });

  describe("settings", () => {
    it("OVERFLOW_URL: an http(s) address, without a trailing slash", () => {
      expect(parseOverflowUrl(`${PARTY2}/`)).toBe(PARTY2);
      expect(parseOverflowUrl("http://localhost:3002")).toBe("http://localhost:3002");
      expect(parseOverflowUrl(undefined)).toBeUndefined();
      expect(parseOverflowUrl("")).toBeUndefined();
      expect(() => parseOverflowUrl("party2.elephantexchange.app")).toThrow(/OVERFLOW_URL/);
      expect(() => parseOverflowUrl("javascript:alert(1)")).toThrow(/OVERFLOW_URL/);
    });

    it("PEER_URLS: tag=address pairs, skipping (with a warning) any that don't make sense", () => {
      const warn = vi.fn();
      expect(parsePeerUrls(`b=${PARTY2}/, c=http://localhost:3003`, warn)).toEqual({ b: PARTY2, c: "http://localhost:3003" });
      expect(warn).not.toHaveBeenCalled();
      expect(parsePeerUrls(undefined, warn)).toEqual({});
      expect(parsePeerUrls("", warn)).toEqual({});

      expect(parsePeerUrls(`B!=${PARTY2},d=ftp://x,e,f=nope,g=${PARTY2}`, warn)).toEqual({ g: PARTY2 });
      expect(warn).toHaveBeenCalledTimes(4);
    });

    it("refuses an overflow or peer address that isn't http(s)", () => {
      const { mailer } = capturingMailer();
      expect(() => createServer({ dbPath: ":memory:", mailer, overflowUrl: "ftp://x" })).toThrow(/overflowUrl/);
      expect(() => createServer({ dbPath: ":memory:", mailer, peerUrls: { b: "javascript:x" } })).toThrow(/peerUrls/);
    });
  });
});
