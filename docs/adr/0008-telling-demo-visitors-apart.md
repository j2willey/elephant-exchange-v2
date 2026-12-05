# Demo visitors are labelled human, automated or ours from what their browser does, not by a CAPTCHA

The admin page filled up with demo Games made by stand-in `@visitors.invalid` accounts: some from people, many from our own blind-review agents and multi-device Playwright runs against the live site, and maybe some from bots. Jim wants to know which were real people without making anyone prove they're human.

So each demo visitor gets a label, kept only as long as the stand-in account (7 days) in `visitor_signals`:

- **Ours**: any request carried our marker, either the `x-elephant-ours` header with the key (the smoke test sends it from `SMOKE_OURS_KEY`) or the `ee_ours` cookie that a browser gets by opening any page once with `?ours=<key>`. The key comes from `OURS_KEY`, or the server makes one and keeps it in `app_keys`; the admin page shows both the link and the header. Page loads that carry it are counted apart from visitors, and their demo visitors and demos started aren't counted at all.
- **Automated**: the browser says so (a headless or library user agent, or `navigator.webdriver`), or behaves like a script: most taps less than 0.25 s apart, clicks with almost no mouse movement, or a demo Game made by a page that never reported in.
- **Human**: at least three taps, keys or scrolls, with none of the above.
- **Not sure**: too little to tell, or from before the labels.

The page counts only how many taps, mouse movements, keys and scrolls there were, how many taps came quickly, and the seconds it was on screen. It never records what was typed or where anyone tapped, it reports only once the app knows it's a demo visitor, and events made by a script (not trusted by the browser) aren't counted.

We chose this over a CAPTCHA, which would put a hurdle in front of exactly the curious people the demo is for, and over a third-party bot score, which would show every visitor to someone else. Other visitors stay as they were: counted once a day without a cookie (`visitors.ts`), never told apart.

## Consequences

- It's a guide, not proof. A careful bot can move the mouse and pause; a person who opens the guided tour and only watches is "Not sure". Each label says why on hover.
- Anyone with the marker link is counted as us, so it stays with us. Changing `OURS_KEY` retires every marker given out.
- Labels go with the stand-in accounts after 7 days; the durable daily counts simply leave our own testing out.
