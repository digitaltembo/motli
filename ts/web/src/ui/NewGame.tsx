import { useState } from "react";
import { GameOptions, GAMES, NETWORK_GAMES } from "../game/setup";
import { DEFAULT_ICE, IceOpts } from "../net/webrtc";
import { readStored, store } from "./storage";

/** Where the game is played: on this screen, or online with each player at their own */
export type Where = "here" | "host" | "join";

export type OnlineRequest =
  | {
      where: "host";
      options: GameOptions;
      name: string;
      players: number;
      ice: IceOpts;
    }
  | { where: "join"; code: string; name: string; ice: IceOpts };

/** Picks a game and its settings */
export function NewGame({
  options,
  onStart,
  onOnline,
  onCancel,
  error,
  busy,
}: {
  options: GameOptions;
  onStart: (o: GameOptions) => void;
  onOnline: (request: OnlineRequest) => void;
  onCancel?: () => void;
  error?: string;
  /** Set while an online game is being set up */
  busy?: boolean;
}) {
  const [where, setWhere] = useState<Where>(() =>
    readStored<Where>("motli.where", "here"),
  );
  const [opts, setOpts] = useState(options);
  const [name, setName] = useState(() => readStored("motli.name", ""));
  const [seats, setSeats] = useState(2);
  const [code, setCode] = useState("");
  const [ice, setIce] = useState<IceOpts>(() =>
    readStored("motli.ice", DEFAULT_ICE),
  );
  const online = where !== "here";
  const games =
    where === "host"
      ? GAMES.filter((g) => NETWORK_GAMES.includes(g.id))
      : GAMES;
  const [names, setNames] = useState(options.players.join(", "));
  // hosting needs a game that can be played online
  const game =
    where === "host" && !NETWORK_GAMES.includes(opts.game)
      ? "scrabble"
      : opts.game;
  const info = GAMES.find((g) => g.id === game);
  const set = (patch: Partial<GameOptions>) =>
    setOpts((o) => ({ ...o, ...patch }));
  const num = (value: string, fallback?: number) => {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
  };

  return (
    <div className="overlay">
      <form
        className="card new-game"
        aria-label="New game"
        onSubmit={(e) => {
          e.preventDefault();
          store("motli.where", where);
          if (online) {
            store("motli.name", name);
            // remembered without the TURN credential, which is asked for each time
            store("motli.ice", {
              ...ice,
              turn: ice.turn && { ...ice.turn, credential: undefined },
            });
            const playerName = name.trim() || "player";
            onOnline(
              where === "host"
                ? {
                    where,
                    options: { ...opts, game, players: [] },
                    name: playerName,
                    players: seats,
                    ice,
                  }
                : { where, code, name: playerName, ice },
            );
            return;
          }
          onStart({
            ...opts,
            players: info?.turns
              ? names
                  .split(",")
                  .map((n) => n.trim())
                  .filter(Boolean)
              : [],
          });
        }}
      >
        <h2>New game</h2>
        <div className="segmented where" role="group" aria-label="Where">
          {(
            [
              ["here", "On this screen"],
              ["host", "Host online"],
              ["join", "Join online"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={where === id}
              onClick={() => setWhere(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {where === "join" ? (
          <div className="fields">
            <NameField name={name} setName={setName} />
            <label>
              Invite code{" "}
              <span className="hint">
                from the host: motli:…, from a browser or a terminal
              </span>
              <textarea
                id="invite-code"
                className="code"
                rows={4}
                required
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <IceFields ice={ice} setIce={setIce} />
          </div>
        ) : (
          <>
            <div className="game-grid" role="radiogroup" aria-label="Game">
              {games.map((g) => (
                <label
                  key={g.id}
                  className={`game-choice ${game === g.id ? "chosen" : ""}`}
                >
                  <input
                    type="radio"
                    name="game"
                    id={`game-${g.id}`}
                    value={g.id}
                    checked={game === g.id}
                    onChange={() => set({ game: g.id, size: undefined })}
                  />
                  {g.name}
                </label>
              ))}
            </div>
            <div className="fields">
              {where === "host" && (
                <>
                  <NameField name={name} setName={setName} />
                  <label>
                    Players <span className="hint">you included</span>
                    <input
                      id="seats"
                      type="number"
                      min={2}
                      max={8}
                      value={seats}
                      onChange={(e) =>
                        setSeats(
                          Math.max(2, Math.min(8, num(e.target.value, 2)!)),
                        )
                      }
                    />
                  </label>
                </>
              )}
              {info?.turns && !online && (
                <label>
                  Players{" "}
                  <span className="hint">
                    names, comma-separated, to take turns on this screen
                  </span>
                  <input
                    id="players"
                    value={names}
                    placeholder="just me"
                    onChange={(e) => setNames(e.target.value)}
                  />
                </label>
              )}
              {game === "wordle" && (
                <label>
                  Word length
                  <input
                    id="length"
                    type="number"
                    min={3}
                    max={8}
                    value={opts.length}
                    onChange={(e) => set({ length: num(e.target.value, 5)! })}
                  />
                </label>
              )}
              {game === "boggle" && (
                <label>
                  Time limit <span className="hint">seconds, 0 for none</span>
                  <input
                    id="time"
                    type="number"
                    min={0}
                    value={opts.time}
                    onChange={(e) => set({ time: num(e.target.value, 180)! })}
                  />
                </label>
              )}
              {game === "nd-scrabble" && (
                <label>
                  Dimensions
                  <input
                    id="dimensions"
                    type="number"
                    min={2}
                    max={4}
                    value={opts.dimensions}
                    onChange={(e) =>
                      set({ dimensions: num(e.target.value, 3)! })
                    }
                  />
                </label>
              )}
              {["boggle", "word-search", "nd-scrabble"].includes(game) && (
                <label>
                  Board size
                  <input
                    id="size"
                    type="number"
                    min={3}
                    max={game === "nd-scrabble" ? 9 : 16}
                    step={game === "nd-scrabble" ? 2 : 1}
                    placeholder="default"
                    value={opts.size ?? ""}
                    onChange={(e) => set({ size: num(e.target.value) })}
                  />
                </label>
              )}
              {where === "host" && <IceFields ice={ice} setIce={setIce} />}
            </div>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          {onCancel && (
            <button type="button" className="text-button" onClick={onCancel}>
              Back to game
            </button>
          )}
          <button
            type="submit"
            className="play-button"
            autoFocus
            disabled={busy}
          >
            {busy
              ? "Connecting…"
              : where === "host"
                ? "Invite players"
                : where === "join"
                  ? "Join"
                  : "Deal"}
          </button>
        </div>
      </form>
    </div>
  );
}

function NameField({
  name,
  setName,
}: {
  name: string;
  setName: (n: string) => void;
}) {
  return (
    <label>
      Your name
      <input
        id="name"
        value={name}
        maxLength={32}
        placeholder="player"
        onChange={(e) => setName(e.target.value)}
      />
    </label>
  );
}

/**
 * Servers for connecting: STUN finds your public address, and TURN relays traffic for
 * networks that block direct connections (it's needed on some, and isn't free to run)
 */
function IceFields({
  ice,
  setIce,
}: {
  ice: IceOpts;
  setIce: (ice: IceOpts) => void;
}) {
  const turn = ice.turn ?? { urls: "" };
  const setTurn = (patch: Partial<NonNullable<IceOpts["turn"]>>) => {
    const next = { ...turn, ...patch };
    setIce({ ...ice, turn: next.urls ? next : undefined });
  };
  return (
    <details className="ice">
      <summary>Connection settings</summary>
      <label>
        STUN servers{" "}
        <span className="hint">
          comma-separated; empty for players on the same network
        </span>
        <input
          id="stun"
          value={ice.stun.join(", ")}
          spellCheck={false}
          onChange={(e) =>
            setIce({
              ...ice,
              stun: e.target.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
        />
      </label>
      <label>
        TURN server{" "}
        <span className="hint">
          turn:host:port, if you can&apos;t connect otherwise
        </span>
        <input
          id="turn"
          value={turn.urls}
          spellCheck={false}
          onChange={(e) => setTurn({ urls: e.target.value.trim() })}
        />
      </label>
      {ice.turn && (
        <div className="pair">
          <label>
            TURN username
            <input
              id="turn-username"
              value={turn.username ?? ""}
              autoComplete="off"
              onChange={(e) => setTurn({ username: e.target.value })}
            />
          </label>
          <label>
            TURN credential
            <input
              id="turn-credential"
              type="password"
              value={turn.credential ?? ""}
              autoComplete="off"
              onChange={(e) => setTurn({ credential: e.target.value })}
            />
          </label>
        </div>
      )}
    </details>
  );
}
