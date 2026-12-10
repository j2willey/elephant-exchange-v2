# Check-in: "Did you bring your gift?"

_Jim, 2026-11-30. Built 2026-11-30._

## The problem

People sign up ahead of the party ("I brought a gift, and I'm playing") from a shared link or an invitation, days before. On the day, some leave the gift on the kitchen counter. Today they're still in line to be called, and nothing asks them again. The Host can remove them, or press Skip when they're called (which puts them back in the pool to be drawn again), but only if the Host knows.

A Player who forgot their gift must never take a Gift from someone else.

## The decision

- **A Game made for later gets a check-in.** Everyone who signed up ahead confirms, once the party is under way, that they really brought their gift.
- **A Game made for right now doesn't.** Everyone is in the room; signing up *is* checking in. It works as it does today.
- It's not a setting buried in Settings: the Host answers one question when making the Game (below), and it follows from that.
- We trust people by default; this is for the absent-minded, not the dishonest.

## When is the swap? (New Game)

The New Game form asks one more question, under the name:

> **When is the swap?**
> ◉ Right now: everyone's here
> ○ Later: I'll send the link ahead

- "Right now" is picked to start with (the quick path stays quick).
- "Later" turns on check-in for this Game. The Game's Settings show the same choice and can change it until the Game starts.
- Hint under "Later": "On the day, everyone who signed up confirms they brought their gift before anyone is called."
- Sending invitations or filling in **When & where** on a "Right now" Game offers to switch it ("Sending the link ahead? Switch this Game to Later, so people confirm on the day").

## Signing up ahead (a Later Game)

Unchanged, but worded as a plan, not a promise:

- Welcome screen, Self sign-up: "**I'm planning to bring a gift**" (was "I brought a gift, and I'm playing"). They're on the Roster as a Player, marked **not yet confirmed**.
- Invitations and the guest list: the Players the Host adds with an email are also not yet confirmed. They confirm on their own phone on the day.
- Players the Host types in with no email (people without a phone) count as confirmed: the Host added them, so the Host vouches for them.
- The Host and Co-hosts who play are confirmed by the Host saying they play.

## On the day: check-in, then Start Game

A Later Game runs in three stages: **Create** (days ahead), **Open check-in** (say, at noon, as lunch starts) and **Start Game** (say, 1:00 or 1:30). Checking in is separate from starting, like checking in for a flight: the Game hasn't started while people check in.

Start Game draws the first Players at once, so check-in has to come before it: if confirmations came after, people would be called before they'd confirmed. And if each person were drawn as they confirmed, the quickest to tap would go first, the worst place in a White Elephant. So:

1. **Open check-in** (the Host's console, beside Start Game). The Game hasn't started; its status becomes **Checking in**. Now:
   - Every phone of a Player not yet confirmed shows, over the Game, **"Did you bring your gift today?"**
     - **Yes, I'm playing**: confirmed.
     - **I forgot it, I'll watch**: off the Roster; they're a Guest (same Name), who can chat, post and react.
   - Someone joining now, on the day, confirms as they join: the welcome screen's box reads **"I brought my gift, and I'm playing"**, and ticking it is the confirmation.
   - The Host's console shows **"14 of 18 confirmed"**, with the ones not yet confirmed listed, each with **Confirm** (they're here, or have no phone) and **Remove** (not here, or no gift).
   - The big screen shows the QR code with "Check in on your phone: 14 of 18 so far".
2. **Start Game** (the Host, when the swap begins). The draw is random among confirmed Players only, so when someone tapped doesn't matter. From here the Game plays as today.

In a Right now Game there's no check-in: Create, then Start Game, as today.

## After the Game starts

- A Player who confirms late joins the Players not yet called, like a Late Arrival, and can be drawn from then on. Once the Final Round has started they get no Turn (as for any Late Arrival).
- A Player who never confirms is never called. The console keeps listing them under "Not yet confirmed" until the Game ends, so the Host can Confirm or Remove them.
- Their phone keeps asking until they answer.
- "I forgot it, I'll watch" still works after the Game starts, as long as they haven't been called.

## Rules (packages/rules)

- A Player gains `confirmed`. The draw (Start, each next draw, Skip's replacement) picks only confirmed Players not yet called.
- New commands, each in the Game's log (ADR-0001), so a replay reproduces the Game:
  - `OpenCheckIn` (Host, setup, Later Game only).
  - `ConfirmPlayer { playerId }` (the Player themselves, or the Host or a Co-host).
  - `AddPlayer` gains `confirmed` (the server sets it: true in a Right now Game, for a Player the Host typed in without an email, or for someone joining once check-in is open).
- `StartGame` in a Later Game needs check-in open, and at least 2 confirmed Players.
- "I forgot it, I'll watch" is `RemovePlayer` plus making them a Guest (People), in one transaction.
- Undo isn't affected: confirming isn't a Pick.

## Server

- `games.when` (`now` | `later`), set by New Game and Settings; changeable until the Game starts.
- `POST /api/games/:id/me/check-in` with `{ playing: boolean }` for the Player's own phone. `true` confirms; `false` removes them and makes them a Guest.
- The Staff confirm anyone through the commands route.
- The Game view tells each phone whether it's waiting on their confirmation.
- Statistics (ADR-0005): count Later Games, confirmations, and "forgot it" answers per Game, so we learn how often it saves a swap.

## Wording (the public wording rule)

- Friendly, not scolding: "Did you bring your gift today?", "I forgot it, I'll watch", "No worries, you can still follow along and chat."
- Never suggest someone can't come without a gift; watching is welcome.

## Tests

- Rules: the draw never calls an unconfirmed Player; a late confirmation joins the pool; Right now Games are unchanged; replay reproduces confirmations.
- Server: confirm and "forgot it" from a phone; only the Player or the Staff can confirm; the Host's typed-in Players count as confirmed.
- Web: a Later Game's phone asks once check-in opens and not before; "I forgot it" makes them a Guest who can still post; the console's count and list; Start Game draws only confirmed Players; a Right now Game shows none of this.
- Guide: a short "Check-in on the day" part under Running the Game.

## Decided (Jim, 2026-11-30)

1. No nudge before check-in: one question, when check-in opens.
2. Start Game with people not yet checked in asks first: "4 haven't checked in yet. Start anyway?"
3. **Tell the Host about the check-in step, clearly and ahead of time**, so they don't arrive at lunch, open the Game, and open check-in and start at the same moment. Opening check-in is a step of its own, as people arrive:
   - New Game (Later): the hint says the day has two steps, Open check-in as people arrive, then Start Game.
   - The Host's tips on a new Later Game's console, and the Guide's "three things to do before the party", say so too.
   - Before check-in opens, a Later Game's console leads with **Open check-in** ("Do this as people arrive, well before you start"), with Start Game second.
