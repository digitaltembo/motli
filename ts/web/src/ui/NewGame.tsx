import { useState } from "react";
import type { OptionSpec } from "@motli/core";
import {
  canHost,
  gameById,
  GameOptions,
  GAMES,
  settingsFor,
} from "../game/setup";
import {
  customGame,
  deleteCustomGame,
  sourceFor,
  useCustomGames,
} from "../game/custom";
import { DEFAULT_ICE, IceOpts } from "../net/webrtc";
import { readStored, store } from "./storage";
import { say } from "../text";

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

/** A game to open in the editor: its YAML, and the custom game it is (if it's one) */
export type EditRequest = { text: string; editing?: string };

/** Picks a game and its settings */
export function NewGame({
  options,
  onStart,
  onOnline,
  onEdit,
  onCancel,
  error,
  busy,
}: {
  options: GameOptions;
  onStart: (o: GameOptions) => void;
  onOnline: (request: OnlineRequest) => void;
  /** Opens the editor, with the choices made so far to come back to */
  onEdit: (request: EditRequest, choices: GameOptions) => void;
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
  // deleting asks again first
  const [deleting, setDeleting] = useState<string>();
  const custom = useCustomGames().map((g) => g.definition);
  const hostable = (list: typeof GAMES) =>
    where === "host" ? list.filter((g) => canHost(g.id)) : list;
  const [names, setNames] = useState(options.players.join(", "));
  // hosting needs a game that can be played online
  const game =
    !gameById(opts.game) || (where === "host" && !canHost(opts.game))
      ? "gridwords"
      : opts.game;
  const info = gameById(game);
  const turns = info?.turns.order === "rotate" && info.players.max > 1;
  const maxSeats = Math.min(info?.players.max ?? 8, 8);
  const set = (patch: Partial<GameOptions>) =>
    setOpts((o) => ({ ...o, ...patch }));
  const setSetting = (name: string, value: number | boolean | string) =>
    setOpts((o) => ({
      ...o,
      settings: {
        ...o.settings,
        [game]: { ...o.settings[game], [name]: value },
      },
    }));
  const num = (value: string, fallback?: number) => {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
  };

  return (
    <div className="overlay">
      <form
        className="card new-game"
        aria-label={say("newGame.title")}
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
            const playerName = name.trim() || say("newGame.defaultName");
            onOnline(
              where === "host"
                ? {
                    where,
                    options: { ...opts, game, players: [] },
                    players: Math.min(seats, maxSeats),
                    name: playerName,
                    ice,
                  }
                : { where, code, name: playerName, ice },
            );
            return;
          }
          onStart({
            ...opts,
            game,
            players: turns
              ? names
                  .split(",")
                  .map((n) => n.trim())
                  .filter(Boolean)
              : [],
          });
        }}
      >
        <h2>{say("newGame.title")}</h2>
        <div
          className="segmented where"
          role="group"
          aria-label={say("newGame.where")}
        >
          {(
            [
              ["here", say("newGame.here")],
              ["host", say("newGame.host")],
              ["join", say("newGame.join")],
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
              {say("newGame.inviteCode")}{" "}
              <span className="hint">{say("newGame.inviteCodeHint")}</span>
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
            <div
              className="game-grid"
              role="radiogroup"
              aria-label={say("newGame.games")}
            >
              {hostable(GAMES).map((g) => (
                <GameChoice
                  key={g.id}
                  id={g.id}
                  name={g.name}
                  chosen={game === g.id}
                  onChoose={() => set({ game: g.id })}
                />
              ))}
            </div>
            {hostable(custom).length > 0 && (
              <>
                <p className="eyebrow">{say("newGame.yourGames")}</p>
                <div
                  className="game-grid"
                  role="radiogroup"
                  aria-label={say("newGame.yourGames")}
                >
                  {hostable(custom).map((g) => (
                    <GameChoice
                      key={g.id}
                      id={g.id}
                      name={g.name}
                      chosen={game === g.id}
                      onChoose={() => set({ game: g.id })}
                    />
                  ))}
                </div>
              </>
            )}
            <div className="game-tools">
              <button
                type="button"
                className="text-button"
                onClick={() => onEdit(sourceFor(game), { ...opts, game })}
              >
                {say(customGame(game) ? "newGame.edit" : "newGame.copy")}
              </button>
              {customGame(game) && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    if (deleting === game) {
                      deleteCustomGame(game);
                      set({ game: "gridwords" });
                      setDeleting(undefined);
                    } else {
                      setDeleting(game);
                    }
                  }}
                  onBlur={() => setDeleting(undefined)}
                >
                  {deleting === game
                    ? say("newGame.confirmDelete", { game: info?.name })
                    : say("newGame.delete")}
                </button>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => onEdit(sourceFor(""), { ...opts, game })}
              >
                {say("newGame.newFile")}
              </button>
              <label className="text-button">
                {say("newGame.openFile")}
                <input
                  type="file"
                  accept=".yaml,.yml,text/yaml"
                  className="visually-hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    void file
                      ?.text()
                      .then((text) => onEdit({ text }, { ...opts, game }));
                  }}
                />
              </label>
            </div>
            {info && <p className="game-description">{info.description}</p>}
            <div className="fields">
              {where === "host" && (
                <>
                  <NameField name={name} setName={setName} />
                  <label>
                    {say("newGame.seats")}{" "}
                    <span className="hint">{say("newGame.seatsHint")}</span>
                    <input
                      id="seats"
                      type="number"
                      min={2}
                      max={maxSeats}
                      value={Math.min(seats, maxSeats)}
                      onChange={(e) =>
                        setSeats(
                          Math.max(
                            2,
                            Math.min(maxSeats, num(e.target.value, 2)!),
                          ),
                        )
                      }
                    />
                  </label>
                </>
              )}
              {turns && !online && (
                <label>
                  {say("newGame.players")}{" "}
                  <span className="hint">{say("newGame.playersHint")}</span>
                  <input
                    id="players"
                    value={names}
                    placeholder={say("newGame.playersPlaceholder")}
                    onChange={(e) => setNames(e.target.value)}
                  />
                </label>
              )}
              {info &&
                Object.entries(info.options).map(([name, spec]) => (
                  <OptionField
                    key={`${game}-${name}`}
                    name={name}
                    spec={spec}
                    value={settingsFor(opts, info)[name]}
                    onChange={(v) => setSetting(name, v)}
                  />
                ))}
              {where === "host" && <IceFields ice={ice} setIce={setIce} />}
            </div>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          {onCancel && (
            <button type="button" className="text-button" onClick={onCancel}>
              {say("newGame.back")}
            </button>
          )}
          <button
            type="submit"
            className="play-button"
            autoFocus
            disabled={busy}
          >
            {say(
              busy
                ? "newGame.connecting"
                : where === "host"
                  ? "newGame.invite"
                  : where === "join"
                    ? "newGame.joinButton"
                    : "newGame.deal",
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

/** A field for one of a game's options, as its definition describes it */
function OptionField({
  name,
  spec,
  value,
  onChange,
}: {
  name: string;
  spec: OptionSpec;
  value: number | boolean | string;
  onChange: (v: number | boolean | string) => void;
}) {
  const id = `option-${name}`;
  const hint = spec.description && spec.description !== spec.label && (
    <span className="hint">{spec.description}</span>
  );
  if (spec.choices) {
    return (
      <label>
        {spec.label} {hint}
        <select
          id={id}
          value={`${value}`}
          onChange={(e) => onChange(e.target.value)}
        >
          {spec.choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (typeof spec.default === "boolean") {
    return (
      <label className="checkbox">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
        {spec.label} {hint}
      </label>
    );
  }
  if (typeof spec.default === "number") {
    return (
      <label>
        {spec.label} {hint}
        <input
          id={id}
          type="number"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={`${value}`}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(n)) {
              onChange(n);
            }
          }}
        />
      </label>
    );
  }
  return (
    <label>
      {spec.label} {hint}
      <input
        id={id}
        value={`${value}`}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function GameChoice({
  id,
  name,
  chosen,
  onChoose,
}: {
  id: string;
  name: string;
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <label className={`game-choice ${chosen ? "chosen" : ""}`}>
      <input
        type="radio"
        name="game"
        id={`game-${id}`}
        value={id}
        checked={chosen}
        onChange={onChoose}
      />
      {name}
    </label>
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
      {say("newGame.name")}
      <input
        id="name"
        value={name}
        maxLength={32}
        placeholder={say("newGame.defaultName")}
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
      <summary>{say("ice.title")}</summary>
      <label>
        {say("ice.stun")} <span className="hint">{say("ice.stunHint")}</span>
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
        {say("ice.turn")} <span className="hint">{say("ice.turnHint")}</span>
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
            {say("ice.turnUsername")}
            <input
              id="turn-username"
              value={turn.username ?? ""}
              autoComplete="off"
              onChange={(e) => setTurn({ username: e.target.value })}
            />
          </label>
          <label>
            {say("ice.turnCredential")}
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
