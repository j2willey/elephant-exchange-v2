import { describe, expect, it } from "vitest";
import {
  activePlayers,
  checkIn,
  decide,
  evolve,
  gameAwards,
  gifts,
  gone,
  newGame,
  holderOf,
  isFrozen,
  lastPick,
  leftoverGiftCount,
  onDeck,
  phase,
  pickCount,
  returnedGifts,
  roster,
  stealCount,
  takenFrom,
  turnCount,
  type Command,
  type DrawFn,
  type GameSettings,
  type GameState,
} from "../src/index.js";

/** A Draw that returns Players in a fixed order, so tests know who is drawn. */
function scriptedDraw(order: string[]): DrawFn {
  const queue = [...order];
  return (candidates) => {
    const next = queue.shift();
    if (next === undefined) throw new Error("scriptedDraw: script ran out");
    if (!candidates.includes(next)) {
      throw new Error(`scriptedDraw: ${next} is not drawable (${candidates.join(", ")})`);
    }
    return next;
  };
}

/** Wraps a Draw and records the candidates offered each time, so tests can check who was drawable. */
function recordingDraw(inner: DrawFn): DrawFn & { offered: string[][] } {
  const offered: string[][] = [];
  const fn = (candidates: string[]) => {
    offered.push([...candidates].sort());
    return inner(candidates);
  };
  return Object.assign(fn, { offered });
}

/** Runs Commands through decide/evolve, failing the test on any RuleError. */
function play(settings: GameSettings, commands: Command[], draw: DrawFn): GameState {
  let state = newGame(settings);
  for (const command of commands) {
    const result = decide(state, command, draw);
    if (!Array.isArray(result)) throw new Error(`RuleError: ${result.message}`);
    for (const event of result) state = evolve(state, event);
  }
  return state;
}

function evolveAll(state: GameState, result: ReturnType<typeof decide>): GameState {
  if (!Array.isArray(result)) throw new Error(`RuleError: ${result.message}`);
  return result.reduce(evolve, state);
}

const addPlayers = (...ids: string[]): Command[] =>
  ids.map((id) => ({ type: "AddPlayer", playerId: id, name: id }));

describe("Starting a Game", () => {
  it("draws one active Player and two On Deck when there is one active slot: the next, and one more as a heads-up", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dan"), { type: "StartGame" }],
      scriptedDraw(["bob", "cat", "ann"]),
    );

    expect(activePlayers(state)).toEqual(["bob"]);
    expect(onDeck(state)).toEqual(["cat", "ann"]);
  });

  it("can't start again once it's under way, or put a Final Round back into play", () => {
    const draw = scriptedDraw(["ann", "bob", "cat"]);
    const playing = play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }],
      draw,
    );
    expect(decide(playing, { type: "StartGame" }, draw)).toMatchObject({ code: "WrongPhase" });

    const final = [
      { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
      { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
      { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
      { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 },
    ] as const;
    const inFinal = final.reduce((s, c) => evolveAll(s, decide(s, c, draw)), playing);
    expect(phase(inFinal)).toBe("finalRound");
    expect(decide(inFinal, { type: "StartGame" }, draw)).toMatchObject({ code: "WrongPhase" });
  });
});

describe("Opening a Gift", () => {
  it("ends the Turn: the On Deck Player becomes active and the next Player is drawn On Deck", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      ],
      scriptedDraw(["bob", "cat", "ann"]),
    );

    expect(turnCount(state)).toBe(1);
    expect(pickCount(state)).toBe(1);
    expect(activePlayers(state)).toEqual(["cat"]);
    expect(onDeck(state)).toEqual(["ann"]);
  });
});

describe("Stealing a Gift", () => {
  it("makes the previous holder a Victim who acts before anyone On Deck, adding a Pick but not a Turn", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
      ],
      draw,
    );

    expect(holderOf(state, "g1")).toBe("cat");
    expect(activePlayers(state)).toEqual(["bob"]);
    expect(onDeck(state)).toEqual(["ann", "dan"]);
    expect(turnCount(state)).toBe(1);
    expect(pickCount(state)).toBe(2);
  });

  it("never offers a Victim to the Draw, and the Turn ends when the Victim opens a Gift", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan"]));
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
      ],
      draw,
    );

    expect(draw.offered.at(-1)).toEqual(["dan"]);
    expect(turnCount(state)).toBe(2);
    expect(pickCount(state)).toBe(3);
    expect(activePlayers(state)).toEqual(["ann"]);
    expect(onDeck(state)).toEqual(["dan"]);
  });
});

describe("No take-backs", () => {
  it("rejects a Victim stealing back the Gift just taken from them", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
      ],
      draw,
    );

    const result = decide(state, { type: "Steal", playerId: "bob", giftId: "g1" }, draw);

    expect(result).toMatchObject({ code: "NoTakeBacks" });
  });

  describe("which Gift each Victim can't steal straight back", () => {
    const draw = () => scriptedDraw(["bob", "cat", "ann", "dan"]);
    const stolen: Command[] = [
      ...addPlayers("ann", "bob", "cat", "dan"),
      { type: "StartGame" },
      { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      { type: "Steal", playerId: "cat", giftId: "g1" },
    ];
    const at = (commands: Command[]) => takenFrom(play({ activeSlots: 1, maxSteals: 3 }, commands, draw()));

    it("is nobody before any Steal", () => {
      expect(at([...addPlayers("ann", "bob", "cat", "dan"), { type: "StartGame" }, { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" }])).toEqual({});
    });

    it("is the Gift just taken from the Victim", () => {
      expect(at(stolen)).toEqual({ bob: "g1" });
    });

    it("ends once the Victim gets any Gift, and moves on down a chain of Steals", () => {
      expect(at([...stolen, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" }])).toEqual({});
      expect(
        at([...stolen, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" }, { type: "Steal", playerId: "ann", giftId: "g2" }]),
      ).toEqual({ bob: "g2" });
    });

    it("comes back with an Undo of the Pick that ended it, and goes with an Undo of the Steal", () => {
      expect(at([...stolen, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" }, { type: "Undo" }])).toEqual({ bob: "g1" });
      expect(at([...stolen, { type: "Undo" }])).toEqual({});
    });
  });
});

describe("Steal limit", () => {
  it("Freezes a Gift on the Steal that reaches the limit, and rejects any further Steal of it", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan", "eve"]);
    const state = play(
      { activeSlots: 1, maxSteals: 2 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" }, // 1st Steal
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
        { type: "Steal", playerId: "ann", giftId: "g1" }, // 2nd Steal: limit reached
        { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
      ],
      draw,
    );

    expect(isFrozen(state, "g1")).toBe(true);
    expect(activePlayers(state)).toEqual(["dan"]);
    expect(decide(state, { type: "Steal", playerId: "dan", giftId: "g1" }, draw)).toMatchObject({
      code: "GiftFrozen",
    });
  });
});

describe("Changing settings mid-Game", () => {
  it("lowering the steal limit Freezes Gifts already at the new limit", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan", "eve"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
        { type: "Steal", playerId: "ann", giftId: "g1" }, // 2 Steals: still stealable under a limit of 3
        { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
        { type: "ChangeSettings", settings: { maxSteals: 2 } }, // game is running long
      ],
      draw,
    );

    expect(isFrozen(state, "g1")).toBe(true);
    expect(decide(state, { type: "Steal", playerId: "dan", giftId: "g1" }, draw)).toMatchObject({
      code: "GiftFrozen",
    });
  });
});

describe("Several active Players", () => {
  it("draws one more On Deck than there are active slots, keeping the On Deck line in order", () => {
    const state = play(
      { activeSlots: 2, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve", "fay"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      ],
      scriptedDraw(["bob", "cat", "dan", "eve", "fay", "ann"]),
    );

    expect(activePlayers(state)).toEqual(["cat", "dan"]);
    expect(onDeck(state)).toEqual(["eve", "fay", "ann"]);
  });
});

describe("Changing the number of active slots mid-Game", () => {
  it("lowering the slots keeps everyone active; On Deck moves up only once the active count is below the new limit", () => {
    const state = play(
      { activeSlots: 3, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve", "fay", "gus", "hal"),
        { type: "StartGame" },
        { type: "ChangeSettings", settings: { activeSlots: 1 } },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "OpenGift", playerId: "cat", giftId: "g2", name: "Lava Lamp" },
      ],
      // Exactly seven Draws: lowering must not trigger any more.
      scriptedDraw(["bob", "cat", "dan", "eve", "fay", "gus", "hal"]),
    );

    expect(activePlayers(state)).toEqual(["dan"]);
    expect(onDeck(state)).toEqual(["eve", "fay", "gus", "hal"]);
  });

  it("once the last over-limit Player opens a Gift, the next On Deck Player becomes active", () => {
    const state = play(
      { activeSlots: 3, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve", "fay", "gus", "hal"),
        { type: "StartGame" },
        { type: "ChangeSettings", settings: { activeSlots: 1 } },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "OpenGift", playerId: "cat", giftId: "g2", name: "Lava Lamp" },
        { type: "OpenGift", playerId: "dan", giftId: "g3", name: "Fondue Set" },
      ],
      scriptedDraw(["bob", "cat", "dan", "eve", "fay", "gus", "hal"]),
    );

    expect(activePlayers(state)).toEqual(["eve"]);
    expect(onDeck(state)).toEqual(["fay", "gus", "hal"]);
  });

  it("raising the slots fills them immediately, plus one more On Deck than there are slots", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve", "fay", "gus", "hal"),
        { type: "StartGame" },
        { type: "ChangeSettings", settings: { activeSlots: 3 } },
      ],
      scriptedDraw(["bob", "cat", "dan", "eve", "fay", "gus", "hal"]),
    );

    expect(activePlayers(state)).toEqual(["bob", "cat", "dan"]);
    expect(onDeck(state)).toEqual(["eve", "fay", "gus", "hal"]);
  });
});

describe("Only active Players can Pick", () => {
  const draw = () => scriptedDraw(["bob", "cat", "ann", "dan"]);
  const started = () =>
    play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dan"), { type: "StartGame" }],
      draw(),
    );

  it("rejects a Player who has not been called yet", () => {
    const result = decide(started(), { type: "OpenGift", playerId: "dan", giftId: "g1", name: "Socks" }, draw());
    expect(result).toMatchObject({ code: "NotActive" });
  });

  it("rejects a Player who is only On Deck", () => {
    const result = decide(started(), { type: "OpenGift", playerId: "cat", giftId: "g1", name: "Socks" }, draw());
    expect(result).toMatchObject({ code: "NotActive" });
  });

  it("rejects a Player who already finished their Turn", () => {
    const d = draw();
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      ],
      d,
    );
    const result = decide(state, { type: "Steal", playerId: "bob", giftId: "g1" }, d);
    expect(result).toMatchObject({ code: "NotActive" });
  });

  it("rejects stealing a Gift that hasn't been opened", () => {
    const result = decide(started(), { type: "Steal", playerId: "bob", giftId: "nope" }, draw());
    expect(result).toMatchObject({ code: "GiftNotOpened" });
  });
});

describe("Late Arrivals", () => {
  it("are drawn On Deck straight away when the On Deck line has room", () => {
    const draw = scriptedDraw(["bob", "ann", "zed"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" }, // Ann moves up; nobody left to draw
        ...addPlayers("zed"),
      ],
      draw,
    );

    expect(activePlayers(state)).toEqual(["ann"]);
    expect(onDeck(state)).toEqual(["zed"]);
  });
});

describe("Skip", () => {
  it("returns an absent called Player to the pool and draws a replacement from everyone else", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan", "bob"]));
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve"),
        { type: "StartGame" },
        { type: "Skip", playerId: "bob" }, // Bob is in the bathroom
      ],
      draw,
    );

    expect(activePlayers(state)).toEqual(["cat"]);
    expect(onDeck(state)).toEqual(["ann", "dan"]);
    expect(draw.offered.at(-1)).toEqual(["dan", "eve"]); // not Bob, or the Skip could draw him straight back

    const later = evolveAll(state, decide(state, { type: "OpenGift", playerId: "cat", giftId: "g1", name: "Chia Pet" }, draw));
    expect(draw.offered.at(-1)).toEqual(["bob", "eve"]); // Bob is back in the pool
    expect(onDeck(later)).toEqual(["dan", "bob"]);
  });

  it("rejects skipping a Victim, who has already played", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
      ],
      draw,
    );

    expect(decide(state, { type: "Skip", playerId: "bob" }, draw)).toMatchObject({ code: "AlreadyPlayed" });
  });
});

describe("Call next", () => {
  it("puts a Player who has to leave early at the front of On Deck; the rest are still drawn at random", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "eve"]));
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dan", "eve"), { type: "StartGame" }, { type: "CallNext", playerId: "dan" }],
      draw,
    );

    expect(activePlayers(state)).toEqual(["bob"]);
    expect(onDeck(state)).toEqual(["dan", "cat", "ann"]);

    const later = evolveAll(state, decide(state, { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" }, draw));
    expect(activePlayers(later)).toEqual(["dan"]); // Dan is up, ahead of Cat
    expect(onDeck(later)).toEqual(["cat", "ann"]);

    const next = evolveAll(later, decide(later, { type: "OpenGift", playerId: "dan", giftId: "g2", name: "Mug" }, draw));
    expect(draw.offered.at(-1)).toEqual(["eve"]); // Dan isn't drawn again
    expect(onDeck(next)).toEqual(["ann", "eve"]);
  });

  it("refuses a Player already called, before the start, or in the Final Round", () => {
    const draw = scriptedDraw(["bob", "cat", "ann"]);
    const before = play({ activeSlots: 1, maxSteals: 3 }, addPlayers("ann", "bob", "cat"), draw);
    expect(decide(before, { type: "CallNext", playerId: "ann" }, draw)).toMatchObject({ code: "WrongPhase" });

    const started = play({ activeSlots: 1, maxSteals: 3 }, [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }], draw);
    expect(decide(started, { type: "CallNext", playerId: "bob" }, draw)).toMatchObject({ code: "AlreadyPlayed" });
    expect(decide(started, { type: "CallNext", playerId: "zed" }, draw)).toMatchObject({ code: "NoSuchPlayer" });
  });
});

describe("Remove", () => {
  it("takes a Player who left early out of the Game, drawing a replacement if they were On Deck", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan", "eve"]));
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve"),
        { type: "StartGame" },
        { type: "RemovePlayer", playerId: "cat" }, // Cat had to leave
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      ],
      draw,
    );

    expect(activePlayers(state)).toEqual(["ann"]);
    expect(onDeck(state)).toEqual(["dan", "eve"]);
    expect(draw.offered.slice(3).flat()).not.toContain("cat"); // the first three Draws were at the start
    expect(draw.offered.at(3)).toEqual(["dan", "eve"]);
  });

  it("rejects removing a Player who holds a Gift", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
      ],
      draw,
    );

    expect(decide(state, { type: "RemovePlayer", playerId: "bob" }, draw)).toMatchObject({ code: "AlreadyPlayed" });
  });
});

describe("Gone home", () => {
  it("sets aside a Player who left, up or On Deck, so the Draw never calls them back; Back returns them to the Draw", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan", "eve"]));
    const commands: Command[] = [
      ...addPlayers("ann", "bob", "cat", "dan", "eve"),
      { type: "StartGame" },
      { type: "MarkGone", playerId: "cat" }, // On Deck, and gone
      { type: "MarkGone", playerId: "bob" }, // up, and gone
    ];
    let state = play({ activeSlots: 1, maxSteals: 3 }, commands, draw);
    expect(activePlayers(state)).toEqual(["ann"]);
    expect(onDeck(state)).toEqual(["dan", "eve"]);
    expect(gone(state)).toEqual(["bob", "cat"]);
    expect(roster(state).map((p) => p.id)).toEqual(["ann", "bob", "cat", "dan", "eve"]);
    expect(draw.offered.slice(3).flat()).not.toContain("cat"); // the first three Draws were at the start
    expect(draw.offered.slice(3).flat()).not.toContain("bob");

    // Cat came back after all: when Ann opens, Cat is drawn again.
    state = play({ activeSlots: 1, maxSteals: 3 }, [...commands, { type: "BringBack", playerId: "cat" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" }], recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan", "eve", "cat"])));
    expect(gone(state)).toEqual(["bob"]);
    expect(activePlayers(state)).toEqual(["dan"]);
    expect(onDeck(state)).toEqual(["eve", "cat"]);
  });

  it("refuses a Player who has played, or before the Game starts; Call next refuses one who's gone", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const setup = play({ activeSlots: 1, maxSteals: 3 }, addPlayers("ann", "bob", "cat", "dan", "eve"), draw);
    expect(decide(setup, { type: "MarkGone", playerId: "ann" }, draw)).toMatchObject({ code: "WrongPhase" });

    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan", "eve"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "MarkGone", playerId: "eve" },
      ],
      draw,
    );
    expect(decide(state, { type: "MarkGone", playerId: "bob" }, draw)).toMatchObject({ code: "AlreadyPlayed" });
    expect(decide(state, { type: "CallNext", playerId: "eve" }, draw)).toMatchObject({ code: "WrongPhase" });
  });
});

describe("Undo", () => {
  it("reverses an opened Gift, returning anyone it caused to be drawn to the pool", () => {
    const draw = recordingDraw(scriptedDraw(["bob", "cat", "ann", "dan", "dan"]));
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" }, // drew Dan On Deck
        { type: "Undo" }, // wrong Player tapped
      ],
      draw,
    );

    expect(activePlayers(state)).toEqual(["bob"]);
    expect(onDeck(state)).toEqual(["cat", "ann"]);
    expect(holderOf(state, "g1")).toBeUndefined();
    expect(turnCount(state)).toBe(0);
    expect(pickCount(state)).toBe(0);

    evolveAll(state, decide(state, { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" }, draw));
    expect(draw.offered.at(-1)).toEqual(["dan"]); // a fresh Draw: Dan is back in the pool
  });

  const stolen = (draw: DrawFn) =>
    play(
      { activeSlots: 1, maxSteals: 1 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "cat", giftId: "g1" }, // Freezes it (limit 1)
      ],
      draw,
    );

  it("reverses a Steal, un-Freezing the Gift and ending the Victim's turn to act", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const before = stolen(draw);
    const state = evolveAll(before, decide(before, { type: "Undo" }, draw));

    expect(holderOf(state, "g1")).toBe("bob");
    expect(isFrozen(state, "g1")).toBe(false);
    expect(activePlayers(state)).toEqual(["cat"]);
    expect(pickCount(state)).toBe(1);
  });

  it("only reverses the last Pick: a second Undo is refused", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "dan"]);
    const before = stolen(draw);
    const once = evolveAll(before, decide(before, { type: "Undo" }, draw));

    expect(decide(once, { type: "Undo" }, draw)).toMatchObject({ code: "NothingToUndo" });
  });

  it("is refused once anything else has changed since the Pick", () => {
    const draw = scriptedDraw(["bob", "cat", "ann", "zed"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
        { type: "ChangeSettings", settings: { maxSteals: 2 } },
      ],
      draw,
    );

    expect(decide(state, { type: "Undo" }, draw)).toMatchObject({ code: "NothingToUndo" });
  });
});

describe("What Undo would take back", () => {
  /** Bob is up first, Cat On Deck; Bob opening draws Ann, then Dan. */
  const draw = () => scriptedDraw(["bob", "cat", "ann", "dan"]);
  const started: Command[] = [...addPlayers("ann", "bob", "cat", "dan"), { type: "StartGame" }];
  const opened: Command[] = [...started, { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Yeti tumbler" }];
  const after = (commands: Command[]) => lastPick(play({ activeSlots: 1, maxSteals: 3 }, commands, draw()));

  it("is nothing before the first Pick", () => {
    expect(after([...addPlayers("ann", "bob")])).toBeNull();
    expect(after(started)).toBeNull();
  });

  it("is the Gift just opened", () => {
    expect(after(opened)).toEqual({ kind: "open", playerId: "bob", giftId: "g1" });
  });

  it("is the Steal just made, and who it was taken from", () => {
    expect(after([...opened, { type: "Steal", playerId: "cat", giftId: "g1" }])).toEqual({ kind: "steal", playerId: "cat", fromPlayerId: "bob", giftId: "g1" });
  });

  it("survives correcting the Gift or renaming the Player, as Undo does", () => {
    expect(
      after([...opened, { type: "DescribeGift", giftId: "g1", name: "Chia Grinch", description: "" }, { type: "RenamePlayer", playerId: "bob", name: "Robert" }]),
    ).toEqual({ kind: "open", playerId: "bob", giftId: "g1" });
  });

  it("is nothing once the Pick is undone", () => {
    expect(after([...opened, { type: "Undo" }])).toBeNull();
    expect(after([...opened, { type: "Steal", playerId: "cat", giftId: "g1" }, { type: "Undo" }])).toBeNull();
  });

  it("is nothing once anything else closes the Undo window", () => {
    expect(after([...opened, { type: "Skip", playerId: "cat" }])).toBeNull();
    expect(after([...opened, { type: "RemovePlayer", playerId: "dan" }])).toBeNull();
    expect(after([...opened, { type: "EndGame" }])).toBeNull();
  });

  describe("in the Final Round", () => {
    const callOrder = () => scriptedDraw(["ann", "bob", "cat"]);
    const allOpened: Command[] = [
      ...addPlayers("ann", "bob", "cat"),
      { type: "StartGame" },
      { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
      { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
      { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
    ];
    const final: Command[] = [...allOpened, { type: "StartFinalRound", finalists: 2, leftoverGifts: 0 }];
    const took: Command[] = [...final, { type: "Steal", playerId: "ann", giftId: "g3" }, { type: "TakeReturnedGift", playerId: "cat", giftId: "g1" }];
    const at = (commands: Command[]) => lastPick(play({ activeSlots: 1, maxSteals: 3 }, commands, callOrder()));

    it("is nothing once the Final Round starts", () => {
      expect(at(allOpened)).toEqual({ kind: "open", playerId: "cat", giftId: "g3" });
      expect(at(final)).toBeNull();
    });

    it("is a Returned Gift just taken from the table", () => {
      expect(at(took)).toEqual({ kind: "takeReturned", playerId: "cat", giftId: "g1" });
    });

    it("is nothing once a Final Round Player keeps their Gift", () => {
      expect(at([...took, { type: "KeepGift", playerId: "bob" }])).toBeNull();
    });
  });
});

describe("Final Round", () => {
  /** Ann, Bob, Cat are called in that order and each opens a Gift: g1, g2, g3. */
  const allOpened: Command[] = [
    ...addPlayers("ann", "bob", "cat"),
    { type: "StartGame" },
    { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
    { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
    { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
  ];
  const callOrder = () => scriptedDraw(["ann", "bob", "cat"]);

  it("gives the first Players called their chance one at a time, the rest waiting On Deck", () => {
    const state = play(
      { activeSlots: 2, maxSteals: 3 },
      [...allOpened, { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 }],
      callOrder(),
    );

    expect(activePlayers(state)).toEqual(["ann"]);
    expect(onDeck(state)).toEqual(["bob"]);
  });

  it("passes the chance on when a Final Round Player keeps their Gift, until nobody is left", () => {
    const start: Command[] = [...allOpened, { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 }];
    const afterAnn = play({ activeSlots: 1, maxSteals: 3 }, [...start, { type: "KeepGift", playerId: "ann" }], callOrder());
    expect(activePlayers(afterAnn)).toEqual(["bob"]);
    expect(holderOf(afterAnn, "g1")).toBe("ann");

    const afterBob = play(
      { activeSlots: 1, maxSteals: 3 },
      [...start, { type: "KeepGift", playerId: "ann" }, { type: "KeepGift", playerId: "bob" }],
      callOrder(),
    );
    expect(activePlayers(afterBob)).toEqual([]);
    expect(onDeck(afterBob)).toEqual([]);
  });

  it("returns a stealing Final Round Player's own Gift to the table; taking it is not a Steal and ends the chain", () => {
    const start: Command[] = [...allOpened, { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 }];
    const afterSteal = play(
      { activeSlots: 1, maxSteals: 3 },
      [...start, { type: "Steal", playerId: "ann", giftId: "g3" }],
      callOrder(),
    );
    expect(holderOf(afterSteal, "g3")).toBe("ann");
    expect(returnedGifts(afterSteal)).toEqual(["g1"]);
    expect(activePlayers(afterSteal)).toEqual(["cat"]);

    const afterTake = play(
      { activeSlots: 1, maxSteals: 3 },
      [...start, { type: "Steal", playerId: "ann", giftId: "g3" }, { type: "TakeReturnedGift", playerId: "cat", giftId: "g1" }],
      callOrder(),
    );
    expect(holderOf(afterTake, "g1")).toBe("cat");
    expect(stealCount(afterTake, "g1")).toBe(0);
    expect(returnedGifts(afterTake)).toEqual([]);
    expect(activePlayers(afterTake)).toEqual(["bob"]); // the next Final Round Player
  });

  it("lets a Victim open a Leftover Gift, and refuses once none are left", () => {
    const draw = callOrder();
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...allOpened,
        { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 },
        { type: "Steal", playerId: "ann", giftId: "g3" },
        { type: "OpenGift", playerId: "cat", giftId: "g4", name: "Snow Globe" }, // the one Leftover Gift
        { type: "Steal", playerId: "bob", giftId: "g4" },
      ],
      draw,
    );

    expect(leftoverGiftCount(state)).toBe(0);
    expect(activePlayers(state)).toEqual(["cat"]);
    expect(decide(state, { type: "OpenGift", playerId: "cat", giftId: "g5", name: "?" }, draw)).toMatchObject({
      code: "NoLeftoverGifts",
    });
  });

  it("puts a Final Round Player's own Gift back on the table when they open a wrapped one instead", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...allOpened,
        { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 },
        { type: "OpenGift", playerId: "ann", giftId: "g4", name: "Snow Globe" },
      ],
      callOrder(),
    );

    expect(holderOf(state, "g4")).toBe("ann");
    expect(holderOf(state, "g1")).toBeUndefined(); // on the table
    expect(gifts(state).filter((g) => g.holderId === "ann")).toHaveLength(1);
    expect(returnedGifts(state)).toEqual(["g1"]);
    expect(leftoverGiftCount(state)).toBe(0);
    expect(activePlayers(state)).toEqual(["bob"]); // her chance is used; the next Final Round Player's turn
  });

  it("lets the next Final Round Player trade their Gift for one left on the table", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...allOpened,
        { type: "StartFinalRound", finalists: 2, leftoverGifts: 1 },
        { type: "OpenGift", playerId: "ann", giftId: "g4", name: "Snow Globe" }, // Ann leaves g1 on the table
        { type: "TakeReturnedGift", playerId: "bob", giftId: "g1" },
      ],
      callOrder(),
    );

    expect(holderOf(state, "g1")).toBe("bob");
    expect(holderOf(state, "g2")).toBeUndefined(); // Bob's Lava Lamp takes its place on the table
    expect(gifts(state).filter((g) => g.holderId === "bob")).toHaveLength(1);
    expect(returnedGifts(state)).toEqual(["g2"]);
    expect(activePlayers(state)).toEqual([]);
  });

  it("won't let a Final Round Player steal the Gift they already hold", () => {
    const draw = callOrder();
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...allOpened, { type: "StartFinalRound", finalists: 2, leftoverGifts: 0 }],
      draw,
    );

    expect(decide(state, { type: "Steal", playerId: "ann", giftId: "g1" }, draw)).toMatchObject({ code: "OwnGift" });
  });

  it("lets a Final Round Player steal back the Gift taken from them earlier in the Game", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
        { type: "Steal", playerId: "bob", giftId: "g1" }, // Ann loses her Chia Pet
        { type: "OpenGift", playerId: "ann", giftId: "g2", name: "Lava Lamp" },
        { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
        { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 },
        { type: "Steal", playerId: "ann", giftId: "g1" }, // and gets it back
      ],
      callOrder(),
    );

    expect(holderOf(state, "g1")).toBe("ann");
    expect(returnedGifts(state)).toEqual(["g2"]);
    expect(activePlayers(state)).toEqual(["bob"]);
  });

  it("can't start while any Player is still taking a Turn", () => {
    const draw = callOrder();
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" }],
      draw,
    );

    expect(decide(state, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }, draw)).toMatchObject({
      code: "TurnsInProgress",
    });
  });

  it("can't start before the Game has, or a second time once every Finalist has had their chance", () => {
    const draw = callOrder();
    const inSetup = play({ activeSlots: 1, maxSteals: 3 }, addPlayers("ann", "bob", "cat"), draw);
    expect(decide(inSetup, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }, draw)).toMatchObject({
      code: "WrongPhase",
    });

    const done = play(
      { activeSlots: 1, maxSteals: 3 },
      [...allOpened, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }, { type: "KeepGift", playerId: "ann" }],
      callOrder(),
    );
    expect(activePlayers(done)).toEqual([]);
    expect(decide(done, { type: "StartFinalRound", finalists: 2, leftoverGifts: 0 }, draw)).toMatchObject({
      code: "WrongPhase",
    });
  });

  it("refuses KeepGift from an active Player who holds no Gift", () => {
    const draw = callOrder();
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }], draw);

    expect(decide(state, { type: "KeepGift", playerId: "ann" }, draw)).toMatchObject({ code: "NothingToKeep" });
  });

  it("can start with a skipped Player still in the pool, who is never drawn during it", () => {
    // The script ends with Dan's two calls: any further Draw would throw.
    const draw = scriptedDraw(["ann", "bob", "cat", "dan", "dan"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dan"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
        { type: "Skip", playerId: "dan" }, // Dan isn't here
        { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" }, // Dan is drawn again...
        { type: "Skip", playerId: "dan" }, // ...and still isn't here
        { type: "StartFinalRound", finalists: 1, leftoverGifts: 1 },
        { type: "Steal", playerId: "ann", giftId: "g3" },
        { type: "OpenGift", playerId: "cat", giftId: "g4", name: "Dan's Gift" },
      ],
      draw,
    );

    expect(holderOf(state, "g4")).toBe("cat");
    expect(activePlayers(state)).toEqual([]);
  });
});

describe("End Game", () => {
  const draw = () => scriptedDraw(["ann", "bob", "cat"]);
  const opened: Command[] = [
    ...addPlayers("ann", "bob", "cat"),
    { type: "StartGame" },
    { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" },
    { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
    { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Fondue Set" },
  ];

  it("ends the Game when the Host says so, after the Final Round or without one", () => {
    const withFinal = play(
      { activeSlots: 1, maxSteals: 3 },
      [...opened, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }, { type: "KeepGift", playerId: "ann" }, { type: "EndGame" }],
      draw(),
    );
    expect(phase(withFinal)).toBe("ended");

    const without = play({ activeSlots: 1, maxSteals: 3 }, [...opened, { type: "EndGame" }], draw());
    expect(phase(without)).toBe("ended");
  });

  it("can end at any moment, even mid-Turn, and accepts nothing afterwards", () => {
    const d = draw();
    const endedEarly = play({ activeSlots: 1, maxSteals: 3 }, [...opened.slice(0, -1), { type: "EndGame" }], d);
    expect(phase(endedEarly)).toBe("ended");
    expect(activePlayers(endedEarly)).toEqual([]); // Cat never got her Turn: the room booking ran out

    const d2 = draw();
    const ended = play({ activeSlots: 1, maxSteals: 3 }, [...opened, { type: "EndGame" }], d2);
    expect(decide(ended, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }, d2)).toMatchObject({
      code: "GameOver",
    });
  });
});

describe("Roster", () => {
  it("lists the Players in the order they were added, without anyone Removed", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        { type: "AddPlayer", playerId: "ann", name: "Ann Smith" },
        { type: "AddPlayer", playerId: "bob", name: "Bob Jones" },
        { type: "AddPlayer", playerId: "cat", name: "Cat Lee" },
        { type: "RemovePlayer", playerId: "bob" },
      ],
      scriptedDraw([]),
    );

    expect(roster(state)).toEqual([
      { id: "ann", name: "Ann Smith" },
      { id: "cat", name: "Cat Lee" },
    ]);
  });
});

describe("Gifts on view", () => {
  it("lists opened Gifts in the order opened, with holder, Steals and whether each is Frozen", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 1 },
      [
        { type: "AddPlayer", playerId: "ann", name: "Ann" },
        { type: "AddPlayer", playerId: "bob", name: "Bob" },
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" },
        { type: "Steal", playerId: "bob", giftId: "g1" },
        { type: "OpenGift", playerId: "ann", giftId: "g2", name: "Mug" },
      ],
      scriptedDraw(["ann", "bob"]),
    );

    expect(gifts(state)).toEqual([
      { id: "g1", name: "Socks", named: true, description: "", holderId: "bob", steals: 1, frozen: true, history: [{ kind: "opened", playerId: "ann" }, { kind: "stolen", playerId: "bob" }] },
      { id: "g2", name: "Mug", named: true, description: "", holderId: "ann", steals: 0, frozen: false, history: [{ kind: "opened", playerId: "ann" }] },
    ]);
  });
});

describe("Describing a Gift", () => {
  const opened: Command[] = [
    ...addPlayers("ann", "bob", "cat"),
    { type: "StartGame" },
    { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet", description: "the 1998 edition" },
  ];
  const draw = () => scriptedDraw(["ann", "bob", "cat"]);

  it("takes an optional description when the Gift is opened", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, opened, draw());
    expect(gifts(state)[0]).toMatchObject({ name: "Chia Pet", description: "the 1998 edition" });

    const plain = play({ activeSlots: 1, maxSteals: 3 }, [...opened.slice(0, -1), { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" }], draw());
    expect(gifts(plain)[0]).toMatchObject({ name: "Socks", description: "" });
  });

  it("corrects a Gift's name and description without touching who holds it or its Steals", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...opened, { type: "Steal", playerId: "bob", giftId: "g1" }, { type: "DescribeGift", giftId: "g1", name: "Chia Grinch", description: "" }],
      draw(),
    );
    expect(gifts(state)[0]).toMatchObject({ name: "Chia Grinch", description: "", holderId: "bob", steals: 1 });
    expect(activePlayers(state)).toEqual(["ann"]); // Ann, the Victim, is still up
  });

  it("leaves the last Pick undoable, and an Undo keeps the correction", () => {
    const d = draw();
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...opened, { type: "Steal", playerId: "bob", giftId: "g1" }, { type: "DescribeGift", giftId: "g1", name: "Chia Grinch", description: "" }, { type: "Undo" }],
      d,
    );
    expect(gifts(state)[0]).toMatchObject({ name: "Chia Grinch", holderId: "ann", steals: 0 });
  });

  it("works after the Game has ended, for the Worst Gift Vote", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...opened, { type: "EndGame" }, { type: "DescribeGift", giftId: "g1", name: "Chia Grinch", description: "" }], draw());
    expect(gifts(state)[0]).toMatchObject({ name: "Chia Grinch" });
  });

  it("refuses a Gift that hasn't been opened", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, opened, draw());
    expect(decide(state, { type: "DescribeGift", giftId: "g9", name: "Mug", description: "" }, draw())).toMatchObject({ code: "GiftNotOpened" });
  });
});

describe("A Gift opened without a name", () => {
  const unnamed = (): Command[] => [
    ...addPlayers("ann", "bob", "cat"),
    { type: "StartGame" },
    { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Chia Pet" },
    { type: "OpenGift", playerId: "cat", giftId: "g2", name: "" },
  ];

  it("is called by who opened it until someone names it, and says it needs a name", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, unnamed(), scriptedDraw(["bob", "cat", "ann"]));
    expect(gifts(state).map((g) => [g.name, g.named])).toEqual([
      ["Chia Pet", true],
      ["cat's gift", false],
    ]);

    const named = play(
      { activeSlots: 1, maxSteals: 3 },
      [...unnamed(), { type: "DescribeGift", giftId: "g2", name: "Lava lamp", description: "" }],
      scriptedDraw(["bob", "cat", "ann"]),
    );
    expect(gifts(named).map((g) => [g.name, g.named])).toEqual([
      ["Chia Pet", true],
      ["Lava lamp", true],
    ]);
  });

  it("keeps the opener's name after it's stolen", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...unnamed(), { type: "Steal", playerId: "ann", giftId: "g2" }],
      scriptedDraw(["bob", "cat", "ann"]),
    );
    expect(gifts(state).find((g) => g.id === "g2")).toMatchObject({ name: "cat's gift", named: false, holderId: "ann" });
  });

  it("is called that in the rules' messages too", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 0 },
      unnamed(),
      scriptedDraw(["bob", "cat", "ann"]),
    );
    expect(decide(state, { type: "Steal", playerId: "ann", giftId: "g2" }, scriptedDraw([]))).toMatchObject({
      code: "GiftFrozen",
      message: "cat's gift is Frozen and can't be stolen",
    });
  });
});

describe("Two people entering the same Turn", () => {
  it("records it once: the second finds the Player is no longer up", () => {
    const draw = scriptedDraw(["bob", "cat", "ann"]);
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }], draw);
    const first = evolveAll(state, decide(state, { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Socks" }, draw));

    expect(decide(first, { type: "OpenGift", playerId: "bob", giftId: "g9", name: "Socks" }, draw)).toMatchObject({ code: "NotActive" });
    expect(gifts(first)).toHaveLength(1);
  });
});

describe("Renaming a Player", () => {
  const started = (): Command[] => [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }];

  it("changes the name everyone sees, even after the Game has ended", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...started(), { type: "EndGame" }, { type: "RenamePlayer", playerId: "bob", name: "Robert" }], scriptedDraw(["bob", "cat", "ann"]));
    expect(roster(state).find((p) => p.id === "bob")!.name).toBe("Robert");
  });

  it("names a Gift opened without a name by the new name", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...started(), { type: "OpenGift", playerId: "bob", giftId: "g1", name: "" }, { type: "RenamePlayer", playerId: "bob", name: "Robert" }],
      scriptedDraw(["bob", "cat", "ann"]),
    );
    expect(gifts(state)[0]!.name).toBe("Robert's gift");
  });

  it("isn't undone by an Undo, which still undoes the Pick", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...started(), { type: "OpenGift", playerId: "bob", giftId: "g1", name: "Mug" }, { type: "RenamePlayer", playerId: "bob", name: "Robert" }, { type: "Undo" }],
      scriptedDraw(["bob", "cat", "ann", "cat"]),
    );
    expect(gifts(state)).toEqual([]);
    expect(roster(state).find((p) => p.id === "bob")!.name).toBe("Robert");
  });

  it("refuses a Player who isn't in the Game", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, started(), scriptedDraw(["bob", "cat", "ann"]));
    expect(decide(state, { type: "RenamePlayer", playerId: "zed", name: "Zed" }, scriptedDraw([]))).toMatchObject({ code: "NoSuchPlayer" });
  });
});

describe("Check-in", () => {
  // Ann and Bob signed up ahead; Cat has no phone, so the Host typed her in, and she counts as here.
  const ahead: Command[] = [...addPlayers("ann", "bob", "cat"), { type: "OpenCheckIn", notConfirmed: ["ann", "bob"] }];

  it("opens before the Game starts, listing who hasn't checked in, without starting it or calling anyone", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, ahead, scriptedDraw([]));
    expect(phase(state)).toBe("setup");
    expect(checkIn(state)).toEqual({ open: true, waiting: ["ann", "bob"] });
    expect(activePlayers(state)).toEqual([]);
  });

  it("is closed in a Game that never opens it, which plays as before", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...addPlayers("ann", "bob"), { type: "StartGame" }], scriptedDraw(["ann", "bob"]));
    expect(checkIn(state)).toEqual({ open: false, waiting: [] });
    expect(activePlayers(state)).toEqual(["ann"]);
  });

  it("opens once, and only before the Game starts", () => {
    const draw = scriptedDraw(["cat", "ann"]);
    const open = play({ activeSlots: 1, maxSteals: 3 }, ahead, draw);
    expect(decide(open, { type: "OpenCheckIn", notConfirmed: [] }, draw)).toMatchObject({ code: "WrongPhase" });
    const started = evolveAll(open, decide(open, { type: "StartGame" }, draw));
    expect(decide(started, { type: "OpenCheckIn", notConfirmed: [] }, draw)).toMatchObject({ code: "WrongPhase" });
  });

  it("starts the Game drawing only the Players who've checked in", () => {
    const draw = recordingDraw(scriptedDraw(["ann", "cat"]));
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...ahead, { type: "ConfirmPlayer", playerId: "ann" }, { type: "StartGame" }], draw);
    expect(draw.offered[0]).toEqual(["ann", "cat"]);
    expect([...activePlayers(state), ...onDeck(state)]).toEqual(["ann", "cat"]);
    expect(checkIn(state).waiting).toEqual(["bob"]);
  });

  it("never calls someone who doesn't check in, even when nobody else is left", () => {
    const draw = scriptedDraw(["cat"]);
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...ahead, { type: "StartGame" }, { type: "OpenGift", playerId: "cat", giftId: "g1", name: "Mug" }], draw);
    expect(activePlayers(state)).toEqual([]);
    expect(onDeck(state)).toEqual([]);
  });

  it("lets someone check in after the start, joining those not yet called, like a Late Arrival", () => {
    const draw = scriptedDraw(["cat", "bob"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...ahead, { type: "StartGame" }, { type: "ConfirmPlayer", playerId: "bob" }],
      draw,
    );
    expect(activePlayers(state)).toEqual(["cat"]);
    expect(onDeck(state)).toEqual(["bob"]);
    expect(checkIn(state).waiting).toEqual(["ann"]);
  });

  it("counts a Player added once check-in is open as checked in, unless added as not yet", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...ahead, { type: "AddPlayer", playerId: "dan", name: "Dan" }, { type: "AddPlayer", playerId: "eve", name: "Eve", confirmed: false }],
      scriptedDraw([]),
    );
    expect(checkIn(state).waiting).toEqual(["ann", "bob", "eve"]);
  });

  it("takes someone who forgot their gift off the list when they're removed", () => {
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...ahead, { type: "RemovePlayer", playerId: "bob" }], scriptedDraw([]));
    expect(checkIn(state).waiting).toEqual(["ann"]);
  });

  it("checks someone in once: a second time changes nothing, and nobody who isn't a Player", () => {
    const draw = scriptedDraw([]);
    const state = play({ activeSlots: 1, maxSteals: 3 }, [...ahead, { type: "ConfirmPlayer", playerId: "ann" }], draw);
    expect(decide(state, { type: "ConfirmPlayer", playerId: "ann" }, draw)).toEqual([]);
    expect(decide(state, { type: "ConfirmPlayer", playerId: "zed" }, draw)).toMatchObject({ code: "NoSuchPlayer" });
  });

  it("isn't undone with a Pick: checking in closes the Undo window like adding a Player", () => {
    const draw = scriptedDraw(["cat", "ann"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...ahead, { type: "StartGame" }, { type: "OpenGift", playerId: "cat", giftId: "g1", name: "Mug" }, { type: "ConfirmPlayer", playerId: "ann" }],
      draw,
    );
    expect(decide(state, { type: "Undo" }, draw)).toMatchObject({ code: "NothingToUndo" });
  });
});

describe("A Gift's journey", () => {
  const journey = (state: GameState, giftId: string) => gifts(state).find((g) => g.id === giftId)!.history;

  it("records who opened it, then each Steal, in order", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat", "dev"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" },
        { type: "Steal", playerId: "bob", giftId: "g1" },
        { type: "OpenGift", playerId: "ann", giftId: "g2", name: "Socks" },
        { type: "Steal", playerId: "cat", giftId: "g1" },
      ],
      scriptedDraw(["ann", "bob", "cat", "dev"]),
    );
    expect(journey(state, "g1")).toEqual([
      { kind: "opened", playerId: "ann" },
      { kind: "stolen", playerId: "bob" },
      { kind: "stolen", playerId: "cat" },
    ]);
  });

  it("records a Gift put back on the table in the Final Round, and taken from it", () => {
    const draw = scriptedDraw(["ann", "bob", "cat"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" },
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" },
        { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Mug" },
        { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 },
        { type: "Steal", playerId: "ann", giftId: "g3" }, // Ann's Socks go back on the table
        { type: "TakeReturnedGift", playerId: "cat", giftId: "g1" },
      ],
      draw,
    );
    expect(journey(state, "g1")).toEqual([
      { kind: "opened", playerId: "ann" },
      { kind: "returned", playerId: "ann" },
      { kind: "taken", playerId: "cat" },
    ]);
    expect(journey(state, "g3")).toEqual([
      { kind: "opened", playerId: "cat" },
      { kind: "stolen", playerId: "ann" },
    ]);
  });

  it("names the Players by id, so a rename shows in it", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" },
        { type: "Steal", playerId: "bob", giftId: "g1" },
        { type: "RenamePlayer", playerId: "bob", name: "Robert" },
      ],
      scriptedDraw(["ann", "bob", "cat"]),
    );
    expect(journey(state, "g1")).toEqual([
      { kind: "opened", playerId: "ann" },
      { kind: "stolen", playerId: "bob" },
    ]);
    expect(roster(state).find((p) => p.id === "bob")!.name).toBe("Robert");
  });

  it("drops the Steal that's undone", () => {
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...addPlayers("ann", "bob", "cat"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" },
        { type: "Steal", playerId: "bob", giftId: "g1" },
        { type: "Undo" },
      ],
      scriptedDraw(["ann", "bob", "cat"]),
    );
    expect(journey(state, "g1")).toEqual([{ kind: "opened", playerId: "ann" }]);
  });
});

describe("The night's awards", () => {
  /**
   * Ann opens Fish, Bob opens Mug; on Cat's turn, Cat steals Fish from Ann and Ann steals Mug from Bob, who opens a Hat
   * (2 Steals in one turn); on Dot's turn, Dot steals Mug from Ann and Ann steals Fish from Cat, who opens a Lamp.
   */
  const night: Command[] = [
    ...addPlayers("ann", "bob", "cat", "dot"),
    { type: "StartGame" },
    { type: "OpenGift", playerId: "ann", giftId: "fish", name: "Fish" },
    { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" },
    { type: "Steal", playerId: "cat", giftId: "fish" },
    { type: "Steal", playerId: "ann", giftId: "mug" },
    { type: "OpenGift", playerId: "bob", giftId: "hat", name: "Hat" },
    { type: "Steal", playerId: "dot", giftId: "mug" },
    { type: "Steal", playerId: "ann", giftId: "fish" },
    { type: "OpenGift", playerId: "cat", giftId: "lamp", name: "Lamp" },
  ];
  const draw = () => scriptedDraw(["ann", "bob", "cat", "dot"]);

  it("names who was stolen from most, and the longest run of Steals in one turn", () => {
    const awards = gameAwards(play({ activeSlots: 1, maxSteals: 3 }, night, draw()));
    expect(awards.mostStolenFrom).toEqual({ playerIds: ["ann"], count: 2 });
    expect(awards.longestChain).toEqual({ count: 2, giftIds: ["fish", "mug"] });
  });

  it("names everyone tied for stolen from most", () => {
    const awards = gameAwards(play({ activeSlots: 1, maxSteals: 3 }, night.slice(0, 10), draw()));
    // So far: Ann stolen from once (Fish), Bob once (Mug): nobody twice.
    expect(awards.mostStolenFrom).toBeNull();
    const more = play({ activeSlots: 1, maxSteals: 3 }, [...night, { type: "EndGame" }], draw());
    expect(gameAwards(more).mostStolenFrom).toEqual({ playerIds: ["ann"], count: 2 });

    const tied = play(
      { activeSlots: 1, maxSteals: 3 },
      [
        ...night.slice(0, 10),
        { type: "Steal", playerId: "dot", giftId: "mug" }, // from Ann, a second time
        { type: "Steal", playerId: "ann", giftId: "hat" }, // from Bob, a second time
        { type: "OpenGift", playerId: "bob", giftId: "lamp", name: "Lamp" },
      ],
      draw(),
    );
    expect(gameAwards(tied).mostStolenFrom).toEqual({ playerIds: ["ann", "bob"], count: 2 });
  });

  it("takes back what an Undo takes back", () => {
    const undone = play({ activeSlots: 1, maxSteals: 3 }, [...night.slice(0, 11), { type: "Undo" }], draw());
    expect(gameAwards(undone).mostStolenFrom).toBeNull();

    const chainUndone = play({ activeSlots: 1, maxSteals: 3 }, [...night.slice(0, 9), { type: "Undo" }], draw());
    expect(gameAwards(chainUndone).longestChain).toBeNull();
  });

  it("names nothing for a quiet Game", () => {
    const quiet = play({ activeSlots: 1, maxSteals: 3 }, night.slice(0, 7), draw());
    expect(gameAwards(quiet)).toEqual({ mostStolenFrom: null, longestChain: null });
  });
});

describe("Two Hosts entering at once", () => {
  it("refuses a Steal from someone the Gift has just left", () => {
    const draw = scriptedDraw(["ann", "bob", "cat", "dev"]);
    const state = play(
      { activeSlots: 2, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dev"), { type: "StartGame" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" }],
      draw,
    );
    // Two Hosts both see Ann holding the Mug; the first records Bob's Steal of it.
    const first = evolveAll(state, decide(state, { type: "Steal", playerId: "bob", giftId: "g1", fromPlayerId: "ann" }, draw));
    // The second, a moment later, records Cat stealing it from Ann too: it's Bob's now, so that's refused.
    expect(decide(first, { type: "Steal", playerId: "cat", giftId: "g1", fromPlayerId: "ann" }, draw)).toMatchObject({
      code: "Changed",
      message: expect.stringContaining("is now with bob"),
    });
    // From the holder the console shows, it goes ahead.
    expect(Array.isArray(decide(first, { type: "Steal", playerId: "cat", giftId: "g1", fromPlayerId: "bob" }, draw))).toBe(true);
  });

  it("refuses an Undo once another Pick has been made since it was pressed", () => {
    const draw = scriptedDraw(["ann", "bob", "cat", "dev"]);
    const state = play(
      { activeSlots: 2, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dev"), { type: "StartGame" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" }],
      draw,
    );
    const shown = lastPick(state)!;
    const later = evolveAll(state, decide(state, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Socks" }, draw));

    expect(decide(later, { type: "Undo", expect: shown }, draw)).toMatchObject({ code: "Changed" });
    expect(decide(later, { type: "Undo", expect: lastPick(later)! }, draw)).toEqual([{ type: "PickUndone" }]);
    expect(decide(state, { type: "Undo", expect: shown }, draw)).toEqual([{ type: "PickUndone" }]);
  });

  it("refuses a Skip that crossed with the Player's own Pick, so they're never drawn again", () => {
    const draw = scriptedDraw(["ann", "bob", "cat", "dev", "eve"]);
    const state = play(
      { activeSlots: 1, maxSteals: 3 },
      [...addPlayers("ann", "bob", "cat", "dev", "eve"), { type: "StartGame" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" }],
      draw,
    );
    expect(decide(state, { type: "Skip", playerId: "ann" }, draw)).toMatchObject({ code: "NotActive" });
    // Bob is up; Cat and Dev are On Deck (one slot, plus the heads-up after it), so Eve hasn't been drawn yet.
    expect(decide(state, { type: "Skip", playerId: "eve" }, draw)).toMatchObject({ code: "NotActive" });
  });
});

describe("Swap holders", () => {
  const journey = (state: GameState, giftId: string) => gifts(state).find((g) => g.id === giftId)!.history;
  // Two at once: Bob opened the Mug but it was entered for Ann; Ann then opened the Socks, entered for Bob.
  const mixedUp = (): GameState =>
    play(
      { activeSlots: 2, maxSteals: 2 },
      [
        ...addPlayers("ann", "bob", "cat", "dev", "eve"),
        { type: "StartGame" },
        { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Mug" },
        { type: "OpenGift", playerId: "bob", giftId: "g2", name: "" },
        { type: "Steal", playerId: "cat", giftId: "g2" },
      ],
      scriptedDraw(["ann", "bob", "cat", "dev", "eve"]),
    );
  const swap = { type: "SwapHolders", giftId: "g1", holderId: "ann", otherGiftId: "g2", otherHolderId: "cat" } as const;

  it("gives each of two Players the other's Gift, as if recorded right, keeping the Steals with each Gift", () => {
    const state = mixedUp();
    const fixed = evolveAll(state, decide(state, swap, scriptedDraw([])));

    expect(holderOf(fixed, "g1")).toBe("cat");
    expect(holderOf(fixed, "g2")).toBe("ann");
    expect(stealCount(fixed, "g2")).toBe(1);
    expect(journey(fixed, "g1")).toEqual([{ kind: "opened", playerId: "cat" }]);
    expect(journey(fixed, "g2")).toEqual([
      { kind: "opened", playerId: "bob" },
      { kind: "stolen", playerId: "ann" },
    ]);
    // Nobody's turn changes, and it isn't a Pick.
    expect(activePlayers(fixed)).toEqual(activePlayers(state));
    expect(pickCount(fixed)).toBe(pickCount(state));
  });

  it("renames a Gift still called by who opened it", () => {
    const state = play(
      { activeSlots: 2, maxSteals: 2 },
      [...addPlayers("ann", "bob", "cat"), { type: "StartGame" }, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "" }, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Hat" }],
      scriptedDraw(["ann", "bob", "cat"]),
    );
    const fixed = evolveAll(state, decide(state, { type: "SwapHolders", giftId: "g1", holderId: "ann", otherGiftId: "g2", otherHolderId: "bob" }, scriptedDraw([])));
    expect(gifts(fixed).find((g) => g.id === "g1")!.name).toBe("bob's gift");
  });

  it("is a correction Undo can't take back, and closes the Undo of the Pick before it", () => {
    const state = mixedUp();
    expect(lastPick(state)).not.toBeNull();
    const fixed = evolveAll(state, decide(state, swap, scriptedDraw([])));
    expect(lastPick(fixed)).toBeNull();
  });

  it("refuses once either Gift has moved since the console showed it", () => {
    const state = mixedUp();
    expect(decide(state, { ...swap, otherHolderId: "bob" }, scriptedDraw([]))).toMatchObject({ code: "Changed" });
    expect(decide(state, { ...swap, otherGiftId: "g1", otherHolderId: "ann" }, scriptedDraw([]))).toMatchObject({ code: "OwnGift" });
    expect(decide(state, { ...swap, otherGiftId: "g9" }, scriptedDraw([]))).toMatchObject({ code: "GiftNotOpened" });
  });

  it("still works once the Game is over, for who went home with what", () => {
    const state = mixedUp();
    const ended = evolveAll(state, decide(state, { type: "EndGame" }, scriptedDraw([])));
    const fixed = evolveAll(ended, decide(ended, swap, scriptedDraw([])));
    expect(holderOf(fixed, "g1")).toBe("cat");
  });
});
