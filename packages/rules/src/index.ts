export type PlayerId = string;
export type GiftId = string;

export interface GameSettings {
  /** How many Players may take Turns at the same time. */
  activeSlots: number;
  /** A Gift is Frozen by the Steal that brings its count to this number. */
  maxSteals: number;
}

/** Picks one Player from the candidates. The server passes real randomness; tests pass a script. */
export type DrawFn = (candidates: PlayerId[]) => PlayerId;

export type Command =
  /** `confirmed: false`: added once check-in is open but not checked in yet (left out, they're checked in). */
  | { type: "AddPlayer"; playerId: PlayerId; name: string; confirmed?: boolean }
  /**
   * Opens check-in before the Game starts (a Game made for later): the Players listed must check in, saying they
   * brought their gift, before they can be drawn. The server says who: those who signed up ahead.
   */
  | { type: "OpenCheckIn"; notConfirmed: PlayerId[] }
  /** A Player checks in (or the Host checks them in): they brought their gift, and can be drawn. */
  | { type: "ConfirmPlayer"; playerId: PlayerId }
  /**
   * A Player not called yet must confirm their gift before they can be drawn: the Host just put their email on the
   * guest list, in a Game made for right now (or once check-in is open). The server sends it, never a console.
   */
  | { type: "UnconfirmPlayer"; playerId: PlayerId }
  | { type: "StartGame" }
  | { type: "OpenGift"; playerId: PlayerId; giftId: GiftId; name: string; description?: string }
  /**
   * `fromPlayerId`: who the console showed holding the Gift. Two Hosts entering at once can't then record a Steal
   * from someone the Gift has just left: it's refused as Changed.
   */
  | { type: "Steal"; playerId: PlayerId; giftId: GiftId; fromPlayerId?: PlayerId }
  | { type: "ChangeSettings"; settings: Partial<GameSettings> }
  | { type: "Skip"; playerId: PlayerId }
  /**
   * The Host or a Co-host calls a Player not yet called to go next, ahead of the random Draw (they have to leave
   * early): they go to the front of On Deck. Everyone else is still drawn at random.
   */
  | { type: "CallNext"; playerId: PlayerId }
  | { type: "RemovePlayer"; playerId: PlayerId }
  /**
   * Gone home: a Player who left before playing is held aside, still on the Roster, and never drawn while they're
   * gone. In case it was a mistake, or they come back, BringBack puts them back among those not called yet.
   */
  | { type: "MarkGone"; playerId: PlayerId }
  | { type: "BringBack"; playerId: PlayerId }
  /** `expect`: the Pick the console said it would take back; refused as Changed if another has been made since. */
  | { type: "Undo"; expect?: LastPick }
  | { type: "StartFinalRound"; finalists: number; leftoverGifts: number }
  | { type: "KeepGift"; playerId: PlayerId }
  | { type: "TakeReturnedGift"; playerId: PlayerId; giftId: GiftId }
  | { type: "EndGame" }
  /** Corrects what an opened Gift is called or adds detail; allowed at any time, even after the Game ends. */
  | { type: "DescribeGift"; giftId: GiftId; name: string; description: string }
  | { type: "RenamePlayer"; playerId: PlayerId; name: string }
  /**
   * Swap holders: a correction, not a Pick. Two Players' Gifts were recorded the wrong way round (a Gift entered for
   * the wrong Player, perhaps turns ago): each takes the other's, as if it had been recorded right. The holders named
   * are who the console showed; if either Gift has moved since, it's refused as Changed.
   */
  | { type: "SwapHolders"; giftId: GiftId; holderId: PlayerId; otherGiftId: GiftId; otherHolderId: PlayerId };

/** What actually happened; these are what the Game's log stores. */
export type Event =
  | { type: "PlayerAdded"; playerId: PlayerId; name: string; confirmed?: false }
  | { type: "CheckInOpened"; notConfirmed: PlayerId[] }
  | { type: "PlayerConfirmed"; playerId: PlayerId }
  | { type: "PlayerUnconfirmed"; playerId: PlayerId }
  | { type: "GameStarted" }
  | { type: "PlayerDrawn"; playerId: PlayerId }
  | { type: "GiftOpened"; playerId: PlayerId; giftId: GiftId; name: string; description?: string }
  | { type: "GiftStolen"; playerId: PlayerId; giftId: GiftId; fromPlayerId: PlayerId }
  | { type: "SettingsChanged"; settings: Partial<GameSettings> }
  | { type: "PlayerSkipped"; playerId: PlayerId }
  | { type: "PlayerCalledNext"; playerId: PlayerId }
  | { type: "PlayerRemoved"; playerId: PlayerId }
  | { type: "PlayerGone"; playerId: PlayerId }
  | { type: "PlayerBack"; playerId: PlayerId }
  | { type: "PickUndone" }
  | { type: "FinalRoundStarted"; finalists: PlayerId[]; leftoverGifts: number }
  | { type: "GiftKept"; playerId: PlayerId }
  | { type: "ReturnedGiftTaken"; playerId: PlayerId; giftId: GiftId }
  | { type: "GameEnded" }
  | { type: "GiftDescribed"; giftId: GiftId; name: string; description: string }
  | { type: "PlayerRenamed"; playerId: PlayerId; name: string }
  | { type: "HoldersSwapped"; giftId: GiftId; otherGiftId: GiftId };

export type RuleErrorCode = "Changed" | "NotActive" | "AlreadyPlayed" | "GiftOnTable" | "NotReturned" | "NoLeftoverGifts" | "TurnsInProgress" | "NothingToKeep" | "GameOver" | "NothingToUndo" | "GiftNotOpened" | "GiftFrozen" | "NoTakeBacks" | "NoSuchPlayer" | "WrongPhase" | "OwnGift";

export interface RuleError {
  code: RuleErrorCode;
  message: string;
}

interface Player {
  id: PlayerId;
  name: string;
  /** Checked in: they brought their gift. Only a Game with check-in has anyone who isn't; only they can be drawn. */
  confirmed: boolean;
  /** Gone home before playing: held aside, never drawn until brought back. */
  gone?: boolean;
}

interface Gift {
  id: GiftId;
  name: string;
  /** Detail beyond the name ("Breville, barely used"); empty when there is none. */
  description: string;
  /** Null only for a Returned Gift, back on the table during the Final Round. */
  holderId: PlayerId | null;
  /** Who opened it; names a Gift opened without a name ("Ann's gift"), even after it's stolen. */
  openedBy: PlayerId;
  steals: number;
  /** Its chain of custody, oldest first: derived from the Picks, so it replays from any log and goes back with an Undo. */
  history: GiftStep[];
}

/**
 * One step in a Gift's journey: opened, stolen, put back on the table in the Final Round ("returned", by the Player
 * who put it back), or taken from the table. By Player id, so it always shows their current name.
 */
export interface GiftStep {
  kind: "opened" | "stolen" | "returned" | "taken";
  playerId: PlayerId;
}

export type Phase = "setup" | "playing" | "finalRound" | "ended";

/** The Pick an Undo would take back, by ids, so it always shows the Gift's and Players' current names. */
export type LastPick =
  | { kind: "open"; playerId: PlayerId; giftId: GiftId }
  | { kind: "steal"; playerId: PlayerId; fromPlayerId: PlayerId; giftId: GiftId }
  | { kind: "takeReturned"; playerId: PlayerId; giftId: GiftId };

export interface GameState {
  settings: GameSettings;
  phase: Phase;
  /** Check-in has opened (a Game made for later): Players not confirmed aren't drawn until they check in. */
  checkIn: boolean;
  /** Unopened Gifts still on the table; counted by the Host when the Final Round starts. */
  leftoverGifts: number;
  players: Player[];
  /** Every Player ever drawn, in order; never offered to the Draw again. */
  called: PlayerId[];
  /**
   * Players who must act now: drawn Players and Victims. Can exceed activeSlots after the
   * Host lowers it; nobody is taken out of action, the limit applies as they finish.
   */
  active: PlayerId[];
  /** Drawn Players waiting for an active slot, in the order they were drawn. */
  onDeck: PlayerId[];
  /** For each Victim, the Gift just taken from them, which they may not steal straight back. */
  takenFrom: Record<PlayerId, GiftId>;
  gifts: Gift[];
  picks: number;
  /** The state just before the most recent Pick, while that Pick can still be undone. */
  beforeLastPick: GameState | null;
  /** The Pick that beforeLastPick would take back; null whenever beforeLastPick is. */
  lastPick: LastPick | null;
  /**
   * Runs of Steals still going, by the Player who must play next (the latest Victim): the Gifts stolen in that turn so
   * far. A run ends when that Player opens, takes or keeps a Gift.
   */
  stealRuns: Record<PlayerId, GiftId[]>;
  /** The longest run of Steals in one turn that has ended, first to reach that length; [] for none. */
  longestRun: GiftId[];
}

export function newGame(settings: GameSettings): GameState {
  return { settings, phase: "setup", checkIn: false, leftoverGifts: 0, players: [], called: [], active: [], onDeck: [], takenFrom: {}, gifts: [], picks: 0, beforeLastPick: null, lastPick: null, stealRuns: {}, longestRun: [] };
}

export function decide(state: GameState, command: Command, draw: DrawFn): Event[] | RuleError {
  if (command.type === "DescribeGift") {
    if (!state.gifts.some((g) => g.id === command.giftId)) return { code: "GiftNotOpened", message: `No opened Gift ${command.giftId}` };
    return [{ type: "GiftDescribed", giftId: command.giftId, name: command.name, description: command.description }];
  }
  if (command.type === "RenamePlayer") {
    // Like correcting a Gift: allowed at any time, even after the Game ends, and never undone.
    if (!state.players.some((p) => p.id === command.playerId)) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
    return [{ type: "PlayerRenamed", playerId: command.playerId, name: command.name }];
  }
  if (command.type === "SwapHolders") return swapHolders(state, command);
  if (state.phase === "ended") return { code: "GameOver", message: "The Game has ended" };
  const isPick =
    command.type === "OpenGift" ||
    command.type === "Steal" ||
    command.type === "KeepGift" ||
    command.type === "TakeReturnedGift";
  if (isPick && !state.active.includes(command.playerId)) {
    return { code: "NotActive", message: "It isn't this Player's Turn" };
  }
  switch (command.type) {
    case "AddPlayer": {
      const added: Event = { type: "PlayerAdded", playerId: command.playerId, name: command.name };
      return withDraws(state, [command.confirmed === false ? { ...added, confirmed: false } : added], draw);
    }
    case "OpenCheckIn": {
      if (state.phase !== "setup" || state.checkIn) {
        return { code: "WrongPhase", message: state.checkIn ? "Check-in is already open" : "The Game has already started" };
      }
      const players = new Set(state.players.map((p) => p.id));
      return [{ type: "CheckInOpened", notConfirmed: command.notConfirmed.filter((id) => players.has(id)) }];
    }
    case "ConfirmPlayer": {
      const player = state.players.find((p) => p.id === command.playerId);
      if (!player) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
      if (player.confirmed) return [];
      return withDraws(state, [{ type: "PlayerConfirmed", playerId: command.playerId }], draw);
    }
    case "UnconfirmPlayer": {
      const player = state.players.find((p) => p.id === command.playerId);
      if (!player) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
      if (state.called.includes(command.playerId) || state.phase === "finalRound") return { code: "AlreadyPlayed", message: "This Player has already been called" };
      if (!player.confirmed) return [];
      return [{ type: "PlayerUnconfirmed", playerId: command.playerId }];
    }
    case "StartGame":
      // A stale console could send it again: never put a Game under way (or a Final Round) back to its start.
      if (state.phase !== "setup") return { code: "WrongPhase", message: "The Game has already started" };
      return withDraws(state, [{ type: "GameStarted" }], draw);
    case "OpenGift":
      if (state.phase === "finalRound" && state.leftoverGifts === 0) {
        return { code: "NoLeftoverGifts", message: "There are no unopened Gifts left on the table" };
      }
      return withDraws(
        state,
        [
          {
            type: "GiftOpened",
            playerId: command.playerId,
            giftId: command.giftId,
            name: command.name,
            ...(command.description ? { description: command.description } : {}),
          },
        ],
        draw,
      );
    case "Steal": {
      const gift = state.gifts.find((g) => g.id === command.giftId);
      if (!gift) return { code: "GiftNotOpened", message: `No opened Gift ${command.giftId}` };
      if (gift.holderId === command.playerId) {
        return { code: "OwnGift", message: "That's your own Gift: keep it, or put it back and take another" };
      }
      if (gift.holderId === null) {
        return { code: "GiftOnTable", message: `${giftLabel(state, gift.id)} is on the table: take it, don't steal it` };
      }
      if (command.fromPlayerId !== undefined && command.fromPlayerId !== gift.holderId) {
        return { code: "Changed", message: `Someone else just changed this: ${giftLabel(state, gift.id)} is now with ${playerName(state, gift.holderId)}` };
      }
      if (gift.steals >= state.settings.maxSteals) {
        return { code: "GiftFrozen", message: `${giftLabel(state, gift.id)} is Frozen and can't be stolen` };
      }
      if (state.takenFrom[command.playerId] === gift.id) {
        return { code: "NoTakeBacks", message: "You can't steal back the Gift just taken from you" };
      }
      return [
        { type: "GiftStolen", playerId: command.playerId, giftId: gift.id, fromPlayerId: gift.holderId },
      ];
    }
    case "ChangeSettings":
      return withDraws(state, [{ type: "SettingsChanged", settings: command.settings }], draw);
    case "Skip":
      if (command.playerId in state.takenFrom) {
        return { code: "AlreadyPlayed", message: "A Victim has already played and can't be skipped" };
      }
      // Only someone up or On Deck: a Skip that crossed with their Pick would put a Player holding a Gift back in the Draw.
      if (!state.active.includes(command.playerId) && !state.onDeck.includes(command.playerId)) {
        return { code: "NotActive", message: `${playerName(state, command.playerId)} isn't up or on deck any more` };
      }
      // The replacement comes from everyone else, or the Skip could draw the same Player straight back.
      return withDraws(state, [{ type: "PlayerSkipped", playerId: command.playerId }], draw, command.playerId);
    case "CallNext": {
      if (state.phase !== "playing") {
        return { code: "WrongPhase", message: state.phase === "setup" ? "The Game hasn't started yet" : "Players can only be called next before the Final Round" };
      }
      const player = state.players.find((p) => p.id === command.playerId);
      if (!player) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
      if (state.called.includes(command.playerId)) return { code: "AlreadyPlayed", message: "This Player has already been called" };
      if (!player.confirmed) return { code: "WrongPhase", message: "This Player hasn't checked in yet" };
      if (player.gone) return { code: "WrongPhase", message: `${player.name} has gone home: bring them back first` };
      return withDraws(state, [{ type: "PlayerCalledNext", playerId: command.playerId }], draw);
    }
    case "RemovePlayer":
      if (command.playerId in state.takenFrom || state.gifts.some((g) => g.holderId === command.playerId)) {
        return { code: "AlreadyPlayed", message: "A Player who has already played can't be removed" };
      }
      return withDraws(state, [{ type: "PlayerRemoved", playerId: command.playerId }], draw);
    case "MarkGone": {
      if (state.phase !== "playing") {
        return { code: "WrongPhase", message: state.phase === "setup" ? "The Game hasn't started yet: remove them instead" : "Players can only go home before the Final Round" };
      }
      const player = state.players.find((p) => p.id === command.playerId);
      if (!player) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
      if (command.playerId in state.takenFrom || state.gifts.some((g) => g.holderId === command.playerId)) {
        return { code: "AlreadyPlayed", message: `${player.name} has already played` };
      }
      if (player.gone) return [];
      // The replacement comes from everyone else, as with a Skip.
      return withDraws(state, [{ type: "PlayerGone", playerId: command.playerId }], draw, command.playerId);
    }
    case "BringBack": {
      const player = state.players.find((p) => p.id === command.playerId);
      if (!player) return { code: "NoSuchPlayer", message: "There's no such Player in this Game" };
      if (!player.gone) return [];
      return withDraws(state, [{ type: "PlayerBack", playerId: command.playerId }], draw);
    }
    case "Undo":
      if (!state.beforeLastPick) return { code: "NothingToUndo", message: "There is no Pick to undo" };
      if (command.expect && !samePick(command.expect, state.lastPick)) {
        return { code: "Changed", message: "Someone else just recorded another pick, so Undo would now take back that one instead. Check it, then press Undo again if that's right" };
      }
      return [{ type: "PickUndone" }];
    case "StartFinalRound": {
      // Once only, and only from regular play: a second one would give the Finalists another chance.
      if (state.phase !== "playing") {
        return { code: "WrongPhase", message: state.phase === "setup" ? "The Game hasn't started yet" : "The Final Round has already started" };
      }
      if (state.active.length > 0) {
        return { code: "TurnsInProgress", message: "Wait until every active Player has a Gift" };
      }
      const finalists = state.called
        .filter((id) => state.gifts.some((g) => g.holderId === id))
        .slice(0, command.finalists);
      return [{ type: "FinalRoundStarted", finalists, leftoverGifts: command.leftoverGifts }];
    }
    case "EndGame":
      // The Host's call, at any moment: the room booking may simply run out.
      return [{ type: "GameEnded" }];
    case "KeepGift":
      if (!state.gifts.some((g) => g.holderId === command.playerId)) {
        return { code: "NothingToKeep", message: "This Player has no Gift to keep" };
      }
      return [{ type: "GiftKept", playerId: command.playerId }];
    case "TakeReturnedGift": {
      const gift = state.gifts.find((g) => g.id === command.giftId);
      if (!gift || gift.holderId !== null) {
        return { code: "NotReturned", message: "That Gift isn't on the table" };
      }
      return [{ type: "ReturnedGiftTaken", playerId: command.playerId, giftId: gift.id }];
    }
  }
}

export function evolve(state: GameState, event: Event): GameState {
  const next = apply(state, event);
  // Undo covers only a Pick and the Draws it caused; any other change closes the window.
  const keepsUndo =
    event.type === "GiftOpened" ||
    event.type === "GiftStolen" ||
    event.type === "ReturnedGiftTaken" ||
    event.type === "PlayerDrawn" ||
    event.type === "GiftDescribed" ||
    event.type === "PlayerRenamed";
  const kept = keepsUndo ? next : { ...next, beforeLastPick: null };
  // Nothing to undo, nothing to show: this also clears it after an Undo, which restores the state before the Pick.
  return kept.beforeLastPick ? kept : { ...kept, lastPick: null };
}

/**
 * A Final Round Player who doesn't keep their Gift puts it back on the table first, then steals, opens a wrapped
 * one, or takes one from the table: they never hold two. Anyone else taking a Gift holds none, so nothing moves.
 */
function putBack(gifts: Gift[], playerId: PlayerId): Gift[] {
  return gifts.map((g) => (g.holderId === playerId ? returned(g, playerId) : g));
}

/** A Gift back on the table, put there by the Player who held it. */
function returned(gift: Gift, playerId: PlayerId): Gift {
  return { ...gift, holderId: null, history: [...gift.history, { kind: "returned", playerId }] };
}

function apply(state: GameState, event: Event): GameState {
  switch (event.type) {
    case "PlayerAdded":
      return { ...state, players: [...state.players, { id: event.playerId, name: event.name, confirmed: event.confirmed ?? true }] };
    case "CheckInOpened":
      return { ...state, checkIn: true, players: state.players.map((p) => (event.notConfirmed.includes(p.id) ? { ...p, confirmed: false } : p)) };
    case "PlayerConfirmed":
      return { ...state, players: state.players.map((p) => (p.id === event.playerId ? { ...p, confirmed: true } : p)) };
    case "PlayerUnconfirmed":
      return { ...state, players: state.players.map((p) => (p.id === event.playerId ? { ...p, confirmed: false } : p)) };
    case "GameStarted":
      return { ...state, phase: "playing" };
    case "FinalRoundStarted":
      // Final Round Players wait On Deck, in call order, and take their chance one at a time.
      return moveUp({
        ...state,
        phase: "finalRound",
        leftoverGifts: event.leftoverGifts,
        onDeck: event.finalists,
      });
    case "PlayerDrawn":
      return moveUp({
        ...state,
        called: [...state.called, event.playerId],
        onDeck: [...state.onDeck, event.playerId],
      });
    case "GiftOpened":
      return moveUp({
        ...state,
        beforeLastPick: { ...state, beforeLastPick: null },
        lastPick: { kind: "open", playerId: event.playerId, giftId: event.giftId },
        active: state.active.filter((id) => id !== event.playerId),
        takenFrom: without(state.takenFrom, event.playerId),
        gifts: [...putBack(state.gifts, event.playerId), { id: event.giftId, name: event.name, description: event.description ?? "", holderId: event.playerId, openedBy: event.playerId, steals: 0, history: [{ kind: "opened", playerId: event.playerId }] }],
        leftoverGifts: state.phase === "finalRound" ? state.leftoverGifts - 1 : state.leftoverGifts,
        picks: state.picks + 1,
        ...endRun(state, event.playerId),
      });
    case "GiftStolen":
      return {
        ...state,
        beforeLastPick: { ...state, beforeLastPick: null },
        lastPick: { kind: "steal", playerId: event.playerId, fromPlayerId: event.fromPlayerId, giftId: event.giftId },
        // The stealer is done; the Victim takes their place, whatever the slot limit.
        active: [...state.active.filter((id) => id !== event.playerId), event.fromPlayerId],
        takenFrom: { ...without(state.takenFrom, event.playerId), [event.fromPlayerId]: event.giftId },
        gifts: state.gifts.map((g) =>
          g.id === event.giftId
            ? { ...g, holderId: event.playerId, steals: g.steals + 1, history: [...g.history, { kind: "stolen", playerId: event.playerId }] }
            : g.holderId === event.playerId
              ? returned(g, event.playerId) // a Final Round stealer's own Gift goes back on the table
              : g,
        ),
        picks: state.picks + 1,
        // The stealer's run (if a Victim stole on) passes to the Victim, one Steal longer.
        stealRuns: { ...without(state.stealRuns, event.playerId), [event.fromPlayerId]: [...(state.stealRuns[event.playerId] ?? []), event.giftId] },
      };
    case "SettingsChanged":
      return moveUp({ ...state, settings: { ...state.settings, ...event.settings } });
    case "ReturnedGiftTaken":
      return moveUp({
        ...state,
        beforeLastPick: { ...state, beforeLastPick: null },
        lastPick: { kind: "takeReturned", playerId: event.playerId, giftId: event.giftId },
        active: state.active.filter((id) => id !== event.playerId),
        takenFrom: without(state.takenFrom, event.playerId),
        gifts: putBack(state.gifts, event.playerId).map((g) =>
          g.id === event.giftId ? { ...g, holderId: event.playerId, history: [...g.history, { kind: "taken", playerId: event.playerId }] } : g,
        ),
        picks: state.picks + 1,
        ...endRun(state, event.playerId),
      });
    case "GiftDescribed": {
      const describe = (g: Gift): Gift => (g.id === event.giftId ? { ...g, name: event.name, description: event.description } : g);
      // An Undo after a correction keeps the correction.
      const before = state.beforeLastPick && { ...state.beforeLastPick, gifts: state.beforeLastPick.gifts.map(describe) };
      return { ...state, gifts: state.gifts.map(describe), beforeLastPick: before };
    }
    case "PlayerRenamed": {
      const rename = (p: Player): Player => (p.id === event.playerId ? { ...p, name: event.name } : p);
      // An Undo after a rename keeps the new name.
      const before = state.beforeLastPick && { ...state.beforeLastPick, players: state.beforeLastPick.players.map(rename) };
      return { ...state, players: state.players.map(rename), beforeLastPick: before };
    }
    case "HoldersSwapped": {
      const gift = state.gifts.find((g) => g.id === event.giftId);
      const other = state.gifts.find((g) => g.id === event.otherGiftId);
      if (!gift?.holderId || !other?.holderId) return state;
      return { ...state, gifts: state.gifts.map((g) => (g === gift ? heldBy(g, other.holderId!) : g === other ? heldBy(g, gift.holderId!) : g)) };
    }
    case "GameEnded":
      return { ...state, phase: "ended", active: [], onDeck: [] };
    case "GiftKept":
      return moveUp({ ...state, active: state.active.filter((id) => id !== event.playerId), ...endRun(state, event.playerId) });
    case "PickUndone":
      // The Draws the Pick caused are undone with it; the redo gets a fresh Draw.
      return state.beforeLastPick ?? state;
    case "PlayerRemoved":
      return moveUp({
        ...state,
        players: state.players.filter((p) => p.id !== event.playerId),
        called: state.called.filter((id) => id !== event.playerId),
        active: state.active.filter((id) => id !== event.playerId),
        onDeck: state.onDeck.filter((id) => id !== event.playerId),
      });
    case "PlayerCalledNext":
      // Ahead of everyone On Deck, so they're up as soon as a slot frees. The line may run one longer for a while.
      return moveUp({
        ...state,
        called: [...state.called, event.playerId],
        onDeck: [event.playerId, ...state.onDeck],
      });
    case "PlayerGone":
      return moveUp({
        ...state,
        players: state.players.map((p) => (p.id === event.playerId ? { ...p, gone: true } : p)),
        called: state.called.filter((id) => id !== event.playerId),
        active: state.active.filter((id) => id !== event.playerId),
        onDeck: state.onDeck.filter((id) => id !== event.playerId),
      });
    case "PlayerBack":
      return { ...state, players: state.players.map((p) => (p.id === event.playerId ? { ...p, gone: false } : p)) };
    case "PlayerSkipped":
      return moveUp({
        ...state,
        called: state.called.filter((id) => id !== event.playerId),
        active: state.active.filter((id) => id !== event.playerId),
        onDeck: state.onDeck.filter((id) => id !== event.playerId),
      });
  }
}

/**
 * A Gift recorded to the wrong Player, corrected: the step that put it in their hands is now the right Player's (and
 * so is the opening, for a Gift still called by who opened it). Its Steals stay with it, as Steals of that Gift.
 */
function heldBy(gift: Gift, playerId: PlayerId): Gift {
  const last = gift.history.at(-1);
  const history = last ? [...gift.history.slice(0, -1), { ...last, playerId }] : gift.history;
  const openedBy = last?.kind === "opened" ? playerId : gift.openedBy;
  return { ...gift, holderId: playerId, openedBy, history };
}

function swapHolders(state: GameState, command: Extract<Command, { type: "SwapHolders" }>): Event[] | RuleError {
  const gift = state.gifts.find((g) => g.id === command.giftId);
  const other = state.gifts.find((g) => g.id === command.otherGiftId);
  if (!gift || !other) return { code: "GiftNotOpened", message: "That Gift hasn't been opened" };
  if (gift === other) return { code: "OwnGift", message: "Pick two different Gifts to swap" };
  if (gift.holderId === null || other.holderId === null) {
    return { code: "GiftOnTable", message: "A Gift on the table has no holder to swap" };
  }
  if (gift.holderId !== command.holderId || other.holderId !== command.otherHolderId) {
    return { code: "Changed", message: `Someone else just changed this: ${giftLabel(state, gift.id)} is now with ${playerName(state, gift.holderId)}, and ${giftLabel(state, other.id)} with ${playerName(state, other.holderId)}` };
  }
  return [{ type: "HoldersSwapped", giftId: gift.id, otherGiftId: other.id }];
}

function samePick(a: LastPick, b: LastPick | null): boolean {
  return b !== null && a.kind === b.kind && a.playerId === b.playerId && a.giftId === b.giftId;
}

function playerName(state: GameState, playerId: PlayerId): string {
  return state.players.find((p) => p.id === playerId)?.name ?? "someone else";
}

/** A Player who opens, takes or keeps a Gift ends the run of Steals that led to them; the longest so far is kept. */
function endRun(state: GameState, playerId: PlayerId): Pick<GameState, "stealRuns" | "longestRun"> {
  const run = state.stealRuns[playerId] ?? [];
  return { stealRuns: without(state.stealRuns, playerId), longestRun: run.length > state.longestRun.length ? run : state.longestRun };
}

function without<V>(record: Record<PlayerId, V>, key: PlayerId): Record<PlayerId, V> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/** Players never yet drawn, and checked in: the pool for the next Draw. */
function notYetCalled(state: GameState): PlayerId[] {
  return state.players.filter((p) => p.confirmed && !p.gone && !state.called.includes(p.id)).map((p) => p.id);
}

/** On Deck Players move up while the active count is below the slot limit. */
function moveUp(state: GameState): GameState {
  const active = [...state.active];
  const onDeck = [...state.onDeck];
  const limit = state.phase === "finalRound" ? 1 : state.settings.activeSlots;
  while (active.length < limit && onDeck.length > 0) {
    active.push(onDeck.shift()!);
  }
  return { ...state, active, onDeck };
}

/**
 * How many Players wait On Deck: one for each slot, so the next round of Turns is already known, and one more as a
 * heads-up (with 1 slot: up now, next, and the one after). More warning to get ready, without giving away the Draw.
 */
export function onDeckLength(slots: number): number {
  return slots + 1;
}

/**
 * Appends Draws after the given events until the active slots are full and the On Deck line
 * holds onDeckLength(slots) Players (or nobody is left to draw).
 */
function withDraws(state: GameState, events: Event[], draw: DrawFn, exclude?: PlayerId): Event[] {
  let next = events.reduce(evolve, state);
  const all = [...events];
  if (next.phase !== "playing") return all;
  const slots = next.settings.activeSlots;
  const drawable = (s: GameState) => notYetCalled(s).filter((id) => id !== exclude);
  let pool = drawable(next);
  while ((next.active.length < slots || next.onDeck.length < onDeckLength(slots)) && pool.length > 0) {
    const drawn: Event = { type: "PlayerDrawn", playerId: draw(pool) };
    all.push(drawn);
    next = evolve(next, drawn);
    pool = drawable(next);
  }
  return all;
}

export function activePlayers(state: GameState): PlayerId[] {
  return state.active;
}

export function onDeck(state: GameState): PlayerId[] {
  return state.onDeck;
}

export function holderOf(state: GameState, giftId: GiftId): PlayerId | undefined {
  return state.gifts.find((g) => g.id === giftId)?.holderId ?? undefined;
}

/** Turns so far: equals the number of Gifts opened. */
export function turnCount(state: GameState): number {
  return state.gifts.length;
}

/** Picks so far: every Gift opened plus every Steal. */
export function pickCount(state: GameState): number {
  return state.picks;
}

export function isFrozen(state: GameState, giftId: GiftId): boolean {
  const gift = state.gifts.find((g) => g.id === giftId);
  return gift !== undefined && gift.steals >= state.settings.maxSteals;
}

export function stealCount(state: GameState, giftId: GiftId): number {
  return state.gifts.find((g) => g.id === giftId)?.steals ?? 0;
}

/** Gifts back on the table during the Final Round, free to take without a Steal. */
export function returnedGifts(state: GameState): GiftId[] {
  return state.gifts.filter((g) => g.holderId === null).map((g) => g.id);
}

export function leftoverGiftCount(state: GameState): number {
  return state.leftoverGifts;
}

/** The Pick an Undo would take back right now, or null when there's nothing to undo. */
export function lastPick(state: GameState): LastPick | null {
  return state.beforeLastPick ? state.lastPick : null;
}

/**
 * For each Victim, the Gift just taken from them, which No Take-Backs keeps them from stealing straight back; it ends
 * once they get any Gift. Consoles use it to show that Gift as off limits instead of offering a Steal that would fail.
 */
export function takenFrom(state: GameState): Record<PlayerId, GiftId> {
  return { ...state.takenFrom };
}

export function phase(state: GameState): Phase {
  return state.phase;
}

/** Whether check-in is open (it stays so once the Game starts), and the Players who haven't checked in, in Roster order. */
export function checkIn(state: GameState): { open: boolean; waiting: PlayerId[] } {
  return { open: state.checkIn, waiting: state.players.filter((p) => !p.confirmed).map((p) => p.id) };
}

/** The Players who have gone home before playing, held aside in case they come back, in Roster order. */
export function gone(state: GameState): PlayerId[] {
  return state.players.filter((p) => p.gone).map((p) => p.id);
}

/**
 * What makes two Names the same to the ear, as the Host calls them out: case, accents, punctuation and spacing
 * don't count, so "jim", "Jim " and "JIM" are one Name, and "José" is "Jose". Names must differ by this in a Game
 * (Jim, 2026-12-11): two Jims add an initial ("Jim W.").
 */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Names in A to Z order, as people read them: "ann" with "Ann", "Émile" with "Emile", "Bob 2" before "Bob 10". */
export const byName = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

export function roster(state: GameState): { id: PlayerId; name: string }[] {
  return state.players.map((p) => ({ id: p.id, name: p.name }));
}

/**
 * What a Gift is called: its name, or for one opened without a name (to keep up with a fast party, named later)
 * "Ann's gift", by who opened it, whoever holds it now.
 */
function giftLabel(state: GameState, giftId: GiftId): string {
  const i = state.gifts.findIndex((g) => g.id === giftId);
  const gift = state.gifts[i];
  if (gift?.name) return gift.name;
  const opener = state.players.find((p) => p.id === gift?.openedBy)?.name;
  return opener ? `${opener}'s gift` : `Gift ${i + 1}`;
}

/** Opened Gifts in the order opened, each with its journey. A null holder is a Returned Gift; `named` is false until someone names it. */
export function gifts(
  state: GameState,
): { id: GiftId; name: string; named: boolean; description: string; holderId: PlayerId | null; steals: number; frozen: boolean; history: GiftStep[] }[] {
  return state.gifts.map((g) => ({
    id: g.id,
    name: giftLabel(state, g.id),
    named: g.name !== "",
    description: g.description,
    holderId: g.holderId,
    steals: g.steals,
    frozen: isFrozen(state, g.id),
    history: g.history.map((step) => ({ ...step })),
  }));
}

/** Strictly factual awards for the end of the night, each only when earned (at least 2); null otherwise. */
export interface GameAwards {
  /** The Player or Players stolen from the most times. */
  mostStolenFrom: { playerIds: PlayerId[]; count: number } | null;
  /** The most Steals in a single turn (one stealing from the next, until someone opened a Gift), and the Gifts stolen. */
  longestChain: { count: number; giftIds: GiftId[] } | null;
}

/**
 * The night's awards, from the Gifts' journeys and the runs of Steals: derived from the log, so they replay from any
 * Game and an Undo takes back what it undoes. A run still going (the Game ended mid-turn) counts too.
 */
export function gameAwards(state: GameState): GameAwards {
  const stolenFrom = new Map<PlayerId, number>();
  for (const gift of state.gifts) {
    gift.history.forEach((step, i) => {
      const from = gift.history[i - 1];
      if (step.kind === "stolen" && from && from.kind !== "returned") stolenFrom.set(from.playerId, (stolenFrom.get(from.playerId) ?? 0) + 1);
    });
  }
  const most = Math.max(0, ...stolenFrom.values());
  // In Roster order, so a tie always lists the same way.
  const playerIds = state.players.map((p) => p.id).filter((id) => stolenFrom.get(id) === most);

  const run = Object.values(state.stealRuns).reduce((longest, r) => (r.length > longest.length ? r : longest), state.longestRun);
  return {
    mostStolenFrom: most >= 2 ? { playerIds, count: most } : null,
    longestChain: run.length >= 2 ? { count: run.length, giftIds: [...new Set(run)] } : null,
  };
}

/**
 * Everything a Host can choose when creating a Game: its two rules plus how it's run. A Host may save their own set
 * and start every Game with it; a saved set is kept whole, so a later change to the recommendations never changes a
 * Host's Games without them knowing.
 */
export interface GameOptions extends GameSettings {
  /** The countdown each Turn shows, as a nudge; 0 for none. Nobody is skipped when it runs out. */
  turnSeconds: number;
  /** Who adds the Players: the Host and Co-hosts only ("host"), or people themselves from their phones too ("self"). */
  rosterMode: "host" | "self";
  /** A name someone picks for themselves waits for a Host or Co-host to approve it. */
  approveNames: boolean;
  /** Posts appear at once ("open"), wait for a Host ("approval"), or nobody can post ("paused"). */
  moderation: "open" | "approval" | "paused";
}

/** What a Host gets with "Use recommended settings". */
export const RECOMMENDED_OPTIONS: Readonly<GameOptions> = Object.freeze({
  activeSlots: 1,
  maxSteals: 3,
  turnSeconds: 60,
  rosterMode: "host",
  approveNames: false,
  moderation: "open",
});

/** The options, in the order they're shown and counted. */
export const OPTION_NAMES = ["activeSlots", "maxSteals", "turnSeconds", "rosterMode", "approveNames", "moderation"] as const satisfies readonly (keyof GameOptions)[];
