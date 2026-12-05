import { defineConfig, devices } from "@playwright/test";

/**
 * The smoke test: real browsers against a running, packaged app (the Docker image locally, or the droplet).
 * Start it first (docker compose up -d --build), then: npm run smoke
 */
const baseURL = process.env["SMOKE_URL"] ?? "http://localhost:3000";

// Against anything but this machine (the live site, say), each run signs in made-up @example.com addresses. With
// Resend switched on there, that sends real emails: a few of the day's allowance gone, and bounces that count
// against the sender's reputation. So it takes saying so: SMOKE_ALLOW_EMAIL=1.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname);
if (!local && process.env["SMOKE_ALLOW_EMAIL"] !== "1") {
  throw new Error(
    `The smoke test would sign in test addresses at ${baseURL}, which emails them if Resend is on there ` +
      "(using the day's allowance, and bouncing). If that's what you want, run it again with SMOKE_ALLOW_EMAIL=1.",
  );
}

// Our own marker (the admin page's Demo visitors section shows the key): with it, every request says it's our test,
// so the live site's statistics leave it out and its demo games show as Ours. Set SMOKE_OURS_KEY to use it.
const oursKey = process.env["SMOKE_OURS_KEY"];

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    ...(oursKey ? { extraHTTPHeaders: { "x-elephant-ours": oursKey } } : {}),
  },
  // Phone-sized: it's a phone-first app. Guests bring both kinds of phone, so every test runs in Chrome on Android
  // and in Safari on an iPhone (Playwright's WebKit, the engine every iPhone browser uses).
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
