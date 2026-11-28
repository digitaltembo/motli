import { useEffect, useRef, useState } from "react";
import {
  canShare,
  checkPuzzles,
  dayOf,
  decodeSharedGame,
  encodeSharedGame,
  PERIODS,
  puzzleKind,
  shareGame,
  splitPuzzles,
  startOfDay,
  type OptionSpec,
} from "@motli/core";
import {
  canHost,
  Corpus,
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
import { isLobbyCode, linkedLobby, linkedPassword, Share } from "../net/server";
import { linkedInvite, readScan } from "../net/links";
import { CodeBox } from "./Lobby";
import { QrScanner } from "./QrScanner";
import {
  linkTo,
  MyShare,
  reshare,
  share,
  ShareKind,
  useMyShares,
} from "./myShares";
import { SharedOnline } from "./SharedOnline";
import { useServer } from "./useServer";
import { readStored, store } from "./storage";
import { say } from "../text";
import { NumberInput } from "./NumberInput";
import { GameIcon } from "./GameIcon";

/** How to ask for puzzles of each kind (see SetBy), and an example */
const PUZZLE_TEXT = {
  words: {
    label: "newGame.puzzlesWords",
    example: "newGame.puzzlesWordsExample",
  },
  letters: {
    label: "newGame.puzzlesLetters",
    example: "newGame.puzzlesLettersExample",
  },
  "words and grid": {
    label: "newGame.puzzlesGrid",
    example: "newGame.puzzlesGridExample",
  },
} as const;

/** Where the game is played: on this screen, or online with each player at their own */
export type Where = "here" | "host" | "join";

export type OnlineRequest =
  | {
      where: "host";
      options: GameOptions;
      name: string;
      players: number;
      ice: IceOpts;
      /** Open a lobby for players to join by code, with this password if any */
      lobby?: { password?: string };
      /** Only show the board here, with every player at their own screen */
      watch?: boolean;
    }
  | {
      where: "join";
      /** A lobby code, or a motli: invite code */
      code: string;
      /** The lobby's password, if it has one */
      password?: string;
      name: string;
      ice: IceOpts;
    };

/** A game to open in the editor: its YAML, and the custom game it is (if it's one) */
export type EditRequest = {
  text: string;
  /** The custom game it is, if it's one */
  editing?: string;
  /** The id it's shared online under, when it was shared from this browser */
  shared?: string;
};

/** Picks a game and its settings */
export function NewGame({
  options,
  onStart,
  onOnline,
  onEdit,
  onCancel,
  error,
  busy,
  corpus,
}: {
  options: GameOptions;
  /** For checking puzzles written to share */
  corpus: Corpus;
  onStart: (o: GameOptions) => void;
  onOnline: (request: OnlineRequest) => void;
  /** Opens the editor, with the choices made so far to come back to */
  onEdit: (request: EditRequest, choices: GameOptions) => void;
  onCancel?: () => void;
  error?: string;
  /** Set while an online game is being set up */
  busy?: boolean;
}) {
  // opened from a lobby's link, or an invite's (scanned from the host's QR code), the page
  // is ready to join it
  const linkedCode = linkedLobby ?? linkedInvite;
  // focus the play button without scrolling the card down to it, so the menu opens at the top
  const playButton = useRef<HTMLButtonElement>(null);
  useEffect(() => playButton.current?.focus({ preventScroll: true }), []);
  const [where, setWhere] = useState<Where>(() =>
    linkedCode ? "join" : readStored<Where>("motli.where", "here"),
  );
  const [opts, setOpts] = useState(options);
  const [name, setName] = useState(() => readStored("motli.name", ""));
  const [seats, setSeats] = useState(2);
  const [code, setCode] = useState(linkedCode ?? "");
  const [scanning, setScanning] = useState(false);
  const [useLobby, setUseLobby] = useState(() =>
    readStored("motli.useLobby", true),
  );
  const [hostPassword, setHostPassword] = useState("");
  // lobbies and sharing online need a motli server; without one, codes and files do
  const server = useServer();
  const [joinPassword, setJoinPassword] = useState(linkedPassword ?? "");
  // hosting: whether this screen only shows the board, while everyone plays from their own
  const [watch, setWatch] = useState(() => readStored("motli.watch", false));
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

  // puzzles written for the game chosen (e.g. a word a day), shared as a file
  const [sharing, setSharing] = useState(false);
  const [puzzles, setPuzzles] = useState("");
  // usually one of PERIODS, but puzzles set elsewhere (e.g. the cli) can last e.g. 2d
  const [every, setEvery] = useState<string>("1d");
  const [starting, setStarting] = useState(dayOf);
  const [fileError, setFileError] = useState<string>();
  const settings = info && settingsFor(opts, info);
  const kind = info && puzzleKind(info, settings);
  const [sharedLink, setSharedLink] = useState<string>();
  const [uploading, setUploading] = useState(false);
  // a set game shared from here, being edited: updating it keeps its link, and its seed,
  // so its puzzles play out as before (e.g. words hidden in the same places)
  const [updatingSet, setUpdatingSet] = useState<{
    mine: MyShare;
    seed: number;
  }>();
  // what's been shared online from here, to edit or take down
  const [managing, setManaging] = useState(false);
  const myGames = useMyShares("games");
  const mySets = useMyShares("sets");
  /** The puzzles written, as a shared puzzles file, if they're all fine */
  const sharedFile = () => {
    if (!info) {
      return undefined;
    }
    const lines = splitPuzzles(info, settings!, puzzles);
    const problems = checkPuzzles(info, settings!, lines, corpus);
    if (problems.length) {
      setFileError(problems.join("\n"));
      return undefined;
    }
    const shared = shareGame(info, settings!, lines, {
      from: startOfDay(starting),
      every,
      seed: updatingSet?.seed,
    });
    return encodeSharedGame(shared);
  };
  /** Saves the puzzles to the motli server, for a link to send instead of a file */
  const shareOnline = async () => {
    setSharedLink(undefined);
    setUploading(true);
    try {
      const file = sharedFile();
      if (file && info) {
        const saved = updatingSet
          ? await reshare("sets", updatingSet.mine, file, info.id)
          : await share("sets", file, info.id);
        setSharedLink(linkTo("sets", saved.id));
        setFileError(undefined);
      }
    } catch (e) {
      setFileError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  const saveShared = () => {
    if (!info) {
      return;
    }
    try {
      const file = sharedFile();
      if (!file) {
        return;
      }
      const blob = new Blob([file], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${info.id}-from-${starting}.motli`;
      a.click();
      URL.revokeObjectURL(a.href);
      setSharing(false);
      setFileError(undefined);
    } catch (e) {
      setFileError((e as Error).message);
    }
  };
  /** Stops editing a set game shared online, leaving it as it was last shared */
  const stopUpdating = () => {
    setUpdatingSet(undefined);
    setPuzzles("");
    setSharedLink(undefined);
  };

  /** Opens something shared from here to edit: a game in the editor, puzzles in the panel */
  const editShared = (kind: ShareKind, mine: MyShare, current: Share) => {
    setFileError(undefined);
    if (kind === "games") {
      onEdit(
        {
          text: current.content,
          shared: mine.id,
          editing: customGame(mine.gameId) ? mine.gameId : undefined,
        },
        { ...opts, game },
      );
      return;
    }
    try {
      const set = decodeSharedGame(current.content);
      const id = set.definition.id;
      if (!gameById(id)) {
        setFileError(
          say("newGame.setGameMissing", { game: set.definition.name }),
        );
        return;
      }
      setWhere("here");
      setOpts((o) => ({
        ...o,
        game: id,
        settings: { ...o.settings, [id]: set.options },
      }));
      const multiline =
        puzzleKind(set.definition, set.options) === "words and grid";
      setPuzzles(set.puzzles.join(multiline ? "\n\n" : "\n"));
      setEvery(set.every);
      setStarting(dayOf(new Date(set.from)));
      setUpdatingSet({ mine, seed: set.seed });
      setSharedLink(linkTo("sets", mine.id));
      setSharing(true);
      setManaging(false);
    } catch (e) {
      setFileError((e as Error).message);
    }
  };

  const openShared = (text: string) => {
    try {
      onStart({ ...local(), shared: decodeSharedGame(text) });
    } catch (e) {
      setFileError((e as Error).message);
    }
  };

  /** The game chosen, to play on this screen */
  const local = (daily?: string): GameOptions => ({
    ...opts,
    game,
    players: turns
      ? names
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean)
      : [],
    daily,
  });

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
            store("motli.useLobby", useLobby);
            if (where === "host") {
              store("motli.watch", watch);
            }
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
                    lobby:
                      server?.lobbies && useLobby
                        ? { password: hostPassword.trim() || undefined }
                        : undefined,
                    watch,
                  }
                : {
                    where,
                    code,
                    password: joinPassword || undefined,
                    name: playerName,
                    ice,
                  },
            );
            return;
          }
          onStart(local());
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
              <span className="hint">
                {say(
                  server?.lobbies
                    ? "newGame.inviteCodeHint"
                    : "newGame.inviteCodeHintNoServer",
                )}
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
            {/* in the apps, a phone's own camera would open the link in a browser instead */}
            <button
              type="button"
              className="text-button scan-button"
              onClick={() => setScanning(true)}
            >
              {say("newGame.scan")}
            </button>
            {scanning && (
              <QrScanner
                hint={say("scan.joinHint")}
                onClose={() => setScanning(false)}
                onScan={(text) => {
                  const scanned = readScan(text);
                  if (!scanned) {
                    return false;
                  }
                  setScanning(false);
                  setCode(scanned.code);
                  if (scanned.password != null) {
                    setJoinPassword(scanned.password);
                  }
                  return true;
                }}
              />
            )}
            {server?.lobbies && isLobbyCode(code) && (
              <label>
                {say("newGame.lobbyPassword")}{" "}
                <span className="hint">{say("newGame.lobbyPasswordHint")}</span>
                <input
                  id="lobby-password"
                  type="password"
                  autoComplete="off"
                  value={joinPassword}
                  onChange={(e) => setJoinPassword(e.target.value)}
                />
              </label>
            )}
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
                  <label className="checkbox">
                    <input
                      id="watch"
                      type="checkbox"
                      checked={watch}
                      onChange={(e) => setWatch(e.target.checked)}
                    />{" "}
                    {say("newGame.watch")}{" "}
                    <span className="hint">{say("newGame.watchHint")}</span>
                  </label>
                  {/* a screen only showing the board doesn't need a name */}
                  {!watch && <NameField name={name} setName={setName} />}
                  <label>
                    {say("newGame.seats")}{" "}
                    <span className="hint">
                      {say(
                        watch
                          ? "newGame.seatsHintWatching"
                          : "newGame.seatsHint",
                      )}
                    </span>
                    <NumberInput
                      id="seats"
                      integer
                      min={2}
                      max={maxSeats}
                      value={Math.min(seats, maxSeats)}
                      onChange={setSeats}
                    />
                  </label>
                  {server?.lobbies && (
                    <label className="checkbox">
                      <input
                        id="use-lobby"
                        type="checkbox"
                        checked={useLobby}
                        onChange={(e) => setUseLobby(e.target.checked)}
                      />{" "}
                      {say("newGame.useLobby")}{" "}
                      <span className="hint">
                        {say("newGame.useLobbyHint")}
                      </span>
                    </label>
                  )}
                  {server?.lobbies && useLobby && (
                    <label>
                      {say("newGame.setPassword")}{" "}
                      <span className="hint">
                        {say("newGame.setPasswordHint")}
                      </span>
                      <input
                        id="host-password"
                        autoComplete="off"
                        spellCheck={false}
                        value={hostPassword}
                        onChange={(e) => setHostPassword(e.target.value)}
                      />
                    </label>
                  )}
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
        {!online && sharing && kind && (
          <div className="share-panel">
            <label>
              {say(PUZZLE_TEXT[kind].label)}
              <textarea
                rows={kind === "words and grid" ? 12 : 6}
                value={puzzles}
                spellCheck={false}
                placeholder={say(PUZZLE_TEXT[kind].example)}
                onChange={(e) => setPuzzles(e.target.value)}
              />
            </label>
            <div className="share-row">
              <label>
                {say("newGame.shareEvery")}{" "}
                <select
                  value={every}
                  onChange={(e) => setEvery(e.target.value)}
                >
                  {PERIODS.map((d) => (
                    <option key={d} value={d}>
                      {say(
                        `newGame.shareEvery.${d}` as "newGame.shareEvery.1d",
                      )}
                    </option>
                  ))}
                  {!(PERIODS as readonly string[]).includes(every) && (
                    <option value={every}>{every}</option>
                  )}
                </select>
              </label>
              <label>
                {say("newGame.shareStarting")}{" "}
                <input
                  type="date"
                  value={starting}
                  required
                  onChange={(e) => setStarting(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="text-button"
                disabled={!puzzles.trim() || !starting}
                onClick={saveShared}
              >
                {say("newGame.saveShared")}
              </button>
              {server?.sets && (
                <button
                  type="button"
                  className="text-button"
                  disabled={!puzzles.trim() || !starting || uploading}
                  onClick={() => void shareOnline()}
                >
                  {say(
                    uploading
                      ? "newGame.sharing"
                      : updatingSet
                        ? "newGame.updateOnline"
                        : "newGame.shareOnline",
                  )}
                </button>
              )}
            </div>
            {updatingSet && (
              <p className="hint">
                {say("newGame.updatingSet", { title: updatingSet.mine.title })}{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={stopUpdating}
                >
                  {say("newGame.stopUpdating")}
                </button>
              </p>
            )}
            <p className="hint">{say("newGame.shareHint")}</p>
            {sharedLink && (
              <>
                <p className="hint">{say("newGame.sharedLink")}</p>
                <CodeBox
                  code={sharedLink}
                  label={say("newGame.sharedLinkLabel")}
                />
              </>
            )}
          </div>
        )}
        {!online && managing && server && (
          <SharedOnline
            kinds={(["games", "sets"] as const).filter((k) => server[k])}
            onEdit={editShared}
          />
        )}
        {(fileError ?? error) && (
          <p className="form-error">{fileError ?? error}</p>
        )}
        <div className="form-actions">
          {onCancel && (
            <button type="button" className="text-button" onClick={onCancel}>
              {say("newGame.back")}
            </button>
          )}
          {!online && (
            <label
              className="text-button"
              title={say("newGame.openSharedHint")}
            >
              {say("newGame.openShared")}
              <input
                type="file"
                accept=".motli,text/plain"
                className="visually-hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void file?.text().then(openShared);
                }}
              />
            </label>
          )}
          {!online && info && canShare(info, settings) && (
            <button
              type="button"
              className="text-button"
              aria-expanded={sharing}
              onClick={() => {
                if (sharing && updatingSet) {
                  stopUpdating();
                }
                setSharing((s) => !s);
              }}
            >
              {say("newGame.share")}
            </button>
          )}
          {!online &&
            (server?.games || server?.sets) &&
            (managing || myGames.length + mySets.length > 0) && (
              <button
                type="button"
                className="text-button"
                aria-expanded={managing}
                onClick={() => setManaging((m) => !m)}
              >
                {say("newGame.sharedOnline")}
              </button>
            )}
          {!online && info?.daily && (
            <button
              type="button"
              className="text-button daily-button"
              title={say("newGame.dailyHint")}
              disabled={busy}
              onClick={() => {
                store("motli.where", where);
                onStart(local(dayOf()));
              }}
            >
              {say("newGame.daily")}
            </button>
          )}
          <button
            type="submit"
            className="play-button"
            ref={playButton}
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
        <NumberInput
          id={id}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={Number(value)}
          onChange={onChange}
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
      <GameIcon id={id} />
      <span>{name}</span>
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
