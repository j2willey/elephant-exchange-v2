import type { Command } from "@elephant/rules";
import { SwapHoldersButton } from "./SwapHolders.js";
import { GiftFilter, matchesFilter } from "./GiftFilter.js";
import { aboutGift, GiftPitch } from "./Pitch.js";
import { useState } from "react";
import type { GameView, Post } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Composer, PostPhoto } from "./Feed.js";
import { useSignedIn } from "./SignIn.js";
import { GiftPostsViewer } from "./GiftPosts.js";
import { GiftJourney, journeyLine } from "./GiftJourney.js";

/** The Gifts list, with Stars, each Gift's newest Post, and the Host's in-place edits (from GamePage). */

/** This device's Stars for a Game: kept on the device, never sent anywhere. */
export function useStars(gameId: string): Stars {
  const api = useApi();
  const [starred, setStarred] = useState(() => new Set(api.stars(gameId)));
  return {
    starred,
    toggle(giftId) {
      const next = new Set(starred);
      if (!next.delete(giftId)) next.add(giftId);
      setStarred(next);
      api.setStars(gameId, [...next]);
    },
  };
}

export interface Stars {
  starred: ReadonlySet<string>;
  toggle: (giftId: string) => void;
}

/**
 * The Gifts in the order they were opened, or A–Z by Gift or by holder; with `stars`, Starred ones come first and
 * each has a Star button.
 * With `posts`, each Gift shows its newest Post and Photo, and a count that opens them all. With `reload`, anyone
 * who can post can add a Photo right from a Gift. With `onEdit` (for the Host), each Gift can be corrected in place.
 */
export function Gifts({
  game,
  stars,
  posts = [],
  reload,
  onEdit,
  send,
  error = null,
}: {
  game: GameView;
  stars?: Stars;
  posts?: Post[];
  reload?: () => void;
  onEdit?: ((giftId: string, gift: { name: string; description: string }) => Promise<unknown>) | undefined;
  /** For the Host and Co-hosts: makes a change (Swap holders), with why the last one wasn't saved in `error`. */
  send?: ((command: Command) => Promise<boolean>) | undefined;
  error?: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const signedIn = useSignedIn() === true;
  const canAdd = reload !== undefined && signedIn && game.phase !== "ended" && game.moderation !== "paused" && !game.muted;
  // Newest first, as in the Feed.
  const about = (giftId: string) => aboutGift(posts, giftId).filter((p) => p.status === "visible");
  const viewed = game.gifts.find((g) => g.id === viewing);
  const holderName = (id: string | null) => (id === null ? "on the table" : (game.players.find((p) => p.id === id)?.name ?? "?"));
  const isStarred = (giftId: string) => stars?.starred.has(giftId) ?? false;
  // In a big Game there are often two of the same Gift, and people look for what a friend has: so A–Z by Gift, or
  // by holder (Gifts on the table last), as well as the order they were opened.
  const [order, setOrder] = useState<"opened" | "gift" | "holder">("opened");
  const az = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
  const holderKey = (id: string | null) => (id === null ? null : (game.players.find((p) => p.id === id)?.name ?? "?"));
  const sorted =
    order === "gift"
      ? [...game.gifts].sort((a, b) => az(a.name, b.name) || az(holderKey(a.holderId) ?? "", holderKey(b.holderId) ?? ""))
      : order === "holder"
        ? [...game.gifts].sort((a, b) => {
            const [ha, hb] = [holderKey(a.holderId), holderKey(b.holderId)];
            return (ha === null ? 1 : 0) - (hb === null ? 1 : 0) || az(ha ?? "", hb ?? "") || az(a.name, b.name);
          })
        : game.gifts;
  const playing = game.phase === "playing" || game.phase === "finalRound";
  // During play a Starred Gift that's Frozen can't be stolen any more: it gives up its place at the top to those that
  // still can, keeping its Star. Once the Game is over, Starred Gifts are all simply at the top.
  const floats = (g: GameView["gifts"][number]) => isStarred(g.id) && !(playing && g.frozen);
  const ordered = [...sorted.filter(floats), ...sorted.filter((g) => !floats(g))];
  // Late in a big swap the list fills with Frozen Gifts nobody can steal: a guest may hide them while it's under way.
  const frozenCount = playing ? game.gifts.filter((g) => g.frozen).length : 0;
  const [hidingFrozen, setHidingFrozen] = useState(false);
  const hiding = hidingFrozen && frozenCount > 0;
  // And with many Gifts, a box to find one, or what a friend has.
  const [query, setQuery] = useState("");
  const searching = game.gifts.length > 10;
  const shown = ordered.filter(
    (g) => !(hiding && g.frozen) && (!searching || matchesFilter(query, g.name, g.holderId === null ? "" : (holderKey(g.holderId) ?? ""))),
  );
  return (
    <section className="card">
      <h2>Gifts</h2>
      {searching && <GiftFilter value={query} onChange={setQuery} />}
      {(game.gifts.length > 3 || frozenCount > 0) && (
        <div className="gift-order" role="group" aria-label="Sort the Gifts">
          {game.gifts.length > 3 && <span className="muted">Sort:</span>}
          {(
            [
              ["opened", "Opened"],
              ["gift", "Gift A–Z"],
              ["holder", "Holder A–Z"],
            ] as const
          ).map(([value, label]) => (
            game.gifts.length > 3 && (
              <button key={value} type="button" className="toggle" aria-pressed={order === value} onClick={() => setOrder(value)}>
                {label}
              </button>
            )
          ))}
          {frozenCount > 0 && (
            <button type="button" className="toggle chip-toggle" aria-pressed={hiding} onClick={() => setHidingFrozen(!hiding)}>
              Hide Frozen ({frozenCount})
            </button>
          )}
        </div>
      )}
      {shown.length === 0 &&
        (searching && query.trim() !== "" ? (
          <p className="muted">No gifts match.</p>
        ) : (
          hiding && <p className="muted">All opened gifts are Frozen.</p>
        ))}
      <ul className="gifts" aria-label="Gifts">
        {shown.map((g) => (
          <li key={g.id} id={`gift-${g.id}`} tabIndex={-1} aria-label={g.name} className={isStarred(g.id) ? "starred" : undefined}>
            {stars && (
              <button className="star" aria-label={`Star ${g.name}`} aria-pressed={isStarred(g.id)} onClick={() => stars.toggle(g.id)}>
                {isStarred(g.id) ? "★" : "☆"}
              </button>
            )}
            <span className="gift-name">
              <strong>{g.name}</strong> — {holderName(g.holderId)}
              {!g.named && !onEdit && <span className="muted"> (details coming)</span>}
              {onEdit && editing !== g.id && (g.named ? (
                <button className="link" aria-label={`Edit ${g.name}`} onClick={() => setEditing(g.id)}>
                  Edit
                </button>
              ) : (
                <button className="needs-name" aria-label={`What is ${g.name}?`} onClick={() => setEditing(g.id)}>
                  ✏️ What is it?
                </button>
              ))}
              {send && editing !== g.id && <SwapHoldersButton game={game} gift={g} send={send} error={error} />}
              {g.description && editing !== g.id && <span className="gift-desc">{g.description}</span>}
              <GiftJourney game={game} gift={g} />
              {onEdit && editing === g.id && (
                <EditGift
                  gift={g.named ? g : { ...g, name: "" }}
                  label={`Edit ${g.name}`}
                  onCancel={() => setEditing(null)}
                  onSave={async (change) => {
                    // Closed only once saved; a change that didn't reach the server stays open to try again.
                    if ((await onEdit(g.id, change)) !== false) setEditing(null);
                  }}
                />
              )}
              <GiftPitch game={game} gift={g} posts={posts} reload={reload} />
              <GiftNewest posts={about(g.id)} giftName={g.name} onOpen={() => setViewing(g.id)} />
              {canAdd && adding !== g.id && (
                <button type="button" className="link" aria-label={`Add a photo of ${g.name}`} onClick={() => setAdding(g.id)}>
                  📷 Add a photo
                </button>
              )}
              {canAdd && adding === g.id && (
                <>
                  <Composer
                    game={game}
                    gift={g}
                    offerSignIn={false}
                    onPosted={() => {
                      setAdding(null);
                      reload();
                    }}
                  />
                  <button type="button" className="link" onClick={() => setAdding(null)}>
                    Cancel
                  </button>
                </>
              )}
            </span>
            <span className="muted">
              {g.steals > 0 && `${g.steals} ${g.steals === 1 ? "steal" : "steals"}`}
              {g.frozen && (
                <span className="badge" title="Stolen as many times as the rules allow: it stays put">
                  Frozen <span className="badge-gloss">(can't be stolen again)</span>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {viewed && <GiftPostsViewer giftName={viewed.name} journey={journeyLine(game, viewed)} posts={about(viewed.id)} onClose={() => setViewing(null)} />}
    </section>
  );
}

/** Under a Gift: its newest Post's words and newest Photo, and how many Posts there are, which opens them all. */
export function GiftNewest({ posts, giftName, onOpen }: { posts: Post[]; giftName: string; onOpen: () => void }) {
  const newest = posts[0];
  const photo = posts.find((p) => p.photo);
  if (!newest) return null;
  return (
    <span className="gift-post">
      {newest.author}
      {newest.text && `: ${newest.text}`}
      <span className="gift-post-row">
        {photo && (
          <button type="button" className="gift-thumb" aria-label={`See the posts about ${giftName}`} onClick={onOpen}>
            <PostPhoto post={photo} className="gift-photo" />
          </button>
        )}
        {posts.length > 1 && (
          <button type="button" className="secondary gift-count" aria-label={`See all ${posts.length} posts about ${giftName}`} onClick={onOpen}>
            📷 {posts.length}
          </button>
        )}
      </span>
    </span>
  );
}

/** The Host's correction to a Gift's name, or the details they add, inline on the phone. */
export function EditGift({
  gift,
  label,
  onSave,
  onCancel,
}: {
  gift: { id: string; name: string; description: string };
  label: string;
  onSave: (gift: { name: string; description: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(gift.name);
  const [description, setDescription] = useState(gift.description);
  return (
    <form
      className="stack edit-gift"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void onSave({ name: name.trim(), description: description.trim() });
      }}
    >
      <label htmlFor={`gift-name-${gift.id}`}>What's inside?</label>
      <input id={`gift-name-${gift.id}`} autoFocus autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor={`gift-desc-${gift.id}`}>Details (optional)</label>
      <input id={`gift-desc-${gift.id}`} autoComplete="off" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="inline">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={!name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}
