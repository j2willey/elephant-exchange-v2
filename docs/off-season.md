# The off-season (decided 2026-12-14)

Between seasons Elephant Exchange rests: Resend is cancelled (Camporee Conductor keeps the free plan's allowance to
itself), the seasonal droplet is destroyed, and the app moves back to the shared droplet. `OFF_SEASON=1` in `.env`
runs it lite, so nobody can make it send email and Hosts can still run a party. The full plan, with the move and the
return next fall, is in Jim's Claude Doc "Elephant Exchange off-season plan".

## What `OFF_SEASON=1` does

- **Nothing is emailed, whatever `RESEND_API_KEY` says.** The server uses `offSeasonMailer` (auth.ts): sign-in links go
  to the log; invitations, feedback requests, contact-form emails and alerts don't exist, and their callers already go
  without. Contact messages are still kept on the admin's Feedback page.
- **Signing in by email is for `ADMIN_EMAILS` only.** Anyone else asking for a link is told it's resting
  (`403 offSeason`). Jim reads his own link from the log:
  `docker compose logs app --since 5m | grep "Sign-in link"`.
- **A lite Host starts with no email** (`POST /api/off-season/host`): a stand-in user on `hosts.invalid`, like a demo
  visitor on `visitors.invalid`, but allowed to host real Games. They get a **Host link** (`/host-key#<key>`): a second
  session for the same user, shown on their home screen and kept in that browser, which signs another device in as
  the same Host. It lasts 30 days, like any session; the key rides after the `#`, so it never reaches a server log.
  Back in season, a lite Host can no longer start real Games (`signInToHost`).
- **Every real Game is host-entered.** Nobody can sign in from a phone, so the server makes `rosterMode` `host` on
  create and when the options change; the screens hide the self sign-up choice, the ✉ email beside a Player, and Send
  invitations.
- **Guests watch.** Watching never needed an email (ADR 0007), so the Game's link and QR code work as always; where a
  guest would sign in (the welcome screen, posting, voting) they're told it's a lite party and they can follow along.
- **The front page says so,** offers a lite party in place of Create a New Game, and points to the contact form for
  anyone who wants the full app back early.

The demo, the guided tour, the Host's Guide and past Games' Highlights are unchanged.

## Bringing it back

Set `OFF_SEASON=` (empty), put `RESEND_API_KEY` back if the season needs email, and `docker compose up -d`. Games lite
Hosts ran stay theirs, through their Host links, until those expire.
