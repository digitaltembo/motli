import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { decodeSharedGame, NetSession, State } from "@motli/core";
import { sound } from "./audio/sound";
import {
  Corpus,
  createGame,
  DEFAULT_OPTIONS,
  GameOptions,
  storedOptions,
  loadCorpus,
} from "./game/setup";
import { useGame } from "./game/useGame";
import { FlatTable } from "./flat/FlatTable";
import { CommandBar, HandOver, HelpPanel, SidePanel, TopBar } from "./ui/Hud";
import { EditRequest, NewGame, OnlineRequest } from "./ui/NewGame";
import { Lobby, LobbyState } from "./ui/Lobby";
import { host, join, joinLobby } from "./net/online";
import { isLobbyCode, sharedGames, sharedSets } from "./net/server";
import { myShare } from "./ui/myShares";
import { ViewControls } from "./ui/ViewControls";
import { VolumeView } from "./ui/volumeRegistry";
import { isVolumeBoard } from "./game/layout";
import { Skin } from "./ui/skins";
import { applyPalette } from "./ui/palette";
import { readStored, store } from "./ui/storage";
import { say } from "./text";

// three.js is only loaded for the 3D theme, and the editor (with its schema validator) when opened
const Table3D = lazy(() => import("./three/Table3D"));
const GameEditor = lazy(() => import("./editor/GameEditor"));

export function App() {
  const [corpus, setCorpus] = useState<Corpus>();
  const [error, setError] = useState<string>();
  const [options, setOptions] = useState<GameOptions>(() =>
    storedOptions(readStored("motli.options", DEFAULT_OPTIONS)),
  );
  const [skin, setSkin] = useState<Skin>(() =>
    readStored("motli.skin", "tabletop"),
  );
  const [state, setState] = useState<State>();
  // the settings of the game on this computer being played, for /replay
  const [played, setPlayed] = useState<GameOptions>();
  const [choosing, setChoosing] = useState(true);
  // each game dealt gets a new id, so play starts afresh
  const [gameId, setGameId] = useState(0);
  // online: the game's session, and the lobby while players join
  const [session, setSession] = useState<NetSession>();
  const [lobby, setLobby] = useState<LobbyState>();
  const [connecting, setConnecting] = useState(false);
  // the game file being edited, if any
  const [editing, setEditing] = useState<EditRequest>();
  const lobbyRef = useRef(lobby);
  lobbyRef.current = lobby;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  /** Leaves the online game being set up or played, if any */
  const leave = useCallback(() => {
    const l = lobbyRef.current;
    if (l?.kind === "host") {
      l.hosting.close();
    } else if (l?.kind === "join") {
      l.joining.close();
    }
    sessionRef.current?.close();
    setLobby(undefined);
    setSession(undefined);
  }, []);
  useEffect(() => leave, [leave]);

  useEffect(() => {
    loadCorpus().then(setCorpus, (e: Error) => setError(e.message));
  }, []);

  // a link to something shared: a game (?game=<id>) to open in the editor, to save as one
  // of your own, or a set game (?set=<id>) to play
  const [linked] = useState(() => {
    const search = globalThis.location?.search ?? "";
    const game = sharedGames.linked(search);
    const set = sharedSets.linked(search);
    return game ? { game } : set ? { set } : undefined;
  });
  const [playing, setPlaying] = useState(linked != null);
  useEffect(() => {
    if (!corpus || !linked) {
      return;
    }
    const opened = linked.game
      ? sharedGames.load(linked.game).then((share) =>
          setEditing({
            text: share.content,
            // shared from this browser, it can be updated from the editor
            shared: myShare("games", share.id)?.id,
          }),
        )
      : sharedSets
          .load(linked.set!)
          .then((share) =>
            start({ ...options, shared: decodeSharedGame(share.content) }),
          );
    opened
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        setPlaying(false);
        // so reloading doesn't open it again
        const url = new URL(location.href);
        url.searchParams.delete("game");
        url.searchParams.delete("set");
        history.replaceState(null, "", url);
      });
  }, [corpus, linked]);

  // before painting, so the page never shows without its colors
  useLayoutEffect(() => applyPalette(skin), [skin]);
  useEffect(() => {
    sound.pack = skin;
    document.documentElement.dataset.skin = skin;
    store("motli.skin", skin);
  }, [skin]);

  const start = (opts: GameOptions) => {
    if (!corpus) {
      return;
    }
    try {
      const game = createGame(corpus, opts);
      leave();
      setState(game);
      setPlayed(opts);
      setGameId((n) => n + 1);
      const { daily: _, shared: __, ...remembered } = opts;
      setOptions(remembered);
      store("motli.options", remembered);
      setChoosing(false);
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** Plays the online game once everyone's joined */
  const playWhenStarted = (s: NetSession, isCurrent: () => boolean) => {
    s.started().then(
      (game) => {
        if (!isCurrent()) {
          return;
        }
        setLobby(undefined);
        setSession(s);
        setState(game);
        setGameId((n) => n + 1);
        setChoosing(false);
        // replays start the game again, for everyone
        s.addTypedListener("start", (again) => {
          if (sessionRef.current === s) {
            setState(again);
            setGameId((n) => n + 1);
          }
        });
      },
      (e: Error) => isCurrent() && setError(e.message),
    );
  };

  const goOnline = async (request: OnlineRequest) => {
    if (!corpus) {
      return;
    }
    setConnecting(true);
    setError(undefined);
    try {
      if (request.where === "host") {
        const hosting = await host(
          corpus,
          request.options,
          request.name,
          request.players,
          request.ice,
          request.lobby,
          request.watch,
        );
        leave();
        setOptions(request.options);
        store("motli.options", { ...options, ...request.options });
        const l: LobbyState = {
          kind: "host",
          hosting,
          players: request.players,
        };
        setLobby(l);
        playWhenStarted(hosting.session, () => lobbyRef.current === l);
      } else {
        const joining = isLobbyCode(request.code)
          ? await joinLobby(
              corpus,
              request.code,
              request.password,
              request.name,
              request.ice,
            )
          : await join(corpus, request.code, request.name, request.ice);
        leave();
        const l: LobbyState = { kind: "join", joining };
        setLobby(l);
        joining.session.then(
          (s) => {
            if (lobbyRef.current !== l) {
              return;
            }
            const joined: LobbyState = { ...l, session: s };
            setLobby(joined);
            playWhenStarted(s, () => lobbyRef.current === joined);
          },
          (e: Error) => lobbyRef.current === l && setError(e.message),
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConnecting(false);
    }
  };

  if (error && !corpus) {
    return <div className="splash">{error}</div>;
  }
  if (!corpus || playing) {
    return (
      <div className="splash">
        {say(playing ? "newGame.loadingShare" : "app.loading")}
      </div>
    );
  }
  return (
    <>
      {state && (
        <Playing
          key={gameId}
          initial={state}
          session={session}
          skin={skin}
          setSkin={setSkin}
          onNewGame={() => setChoosing(true)}
          onReplay={() => played && start(played)}
          paused={choosing || lobby != null || editing != null}
        />
      )}
      {editing ? (
        <Suspense
          fallback={<div className="overlay">{say("app.openingEditor")}</div>}
        >
          <GameEditor
            initial={editing}
            corpus={corpus}
            onClose={() => setEditing(undefined)}
            onUse={(id) => {
              const next = { ...options, game: id };
              setOptions(next);
              store("motli.options", next);
              setEditing(undefined);
              setChoosing(true);
            }}
          />
        </Suspense>
      ) : lobby ? (
        <Lobby
          lobby={lobby}
          error={error}
          onCancel={() => {
            leave();
            setError(undefined);
          }}
        />
      ) : (
        (choosing || !state) && (
          <NewGame
            options={options}
            corpus={corpus}
            onStart={start}
            onOnline={(r) => void goOnline(r)}
            onEdit={(request, choices) => {
              setOptions(choices);
              setEditing(request);
            }}
            onCancel={state ? () => setChoosing(false) : undefined}
            error={error}
            busy={connecting}
          />
        )
      )}
    </>
  );
}

function Playing({
  initial,
  session,
  skin,
  setSkin,
  onNewGame,
  onReplay,
  paused,
}: {
  initial: State;
  session?: NetSession;
  skin: Skin;
  setSkin: (s: Skin) => void;
  onNewGame: () => void;
  onReplay: () => void;
  paused: boolean;
}) {
  const game = useGame(initial, onNewGame, onReplay, session);
  // boards of 3+ dimensions: flat slices, or a volume that can be turned (remembered)
  const [view, setViewState] = useState<VolumeView>(() => ({
    mode: readStored<{ mode: VolumeView["mode"] }>("motli.view", { mode: "3d" })
      .mode,
    reset: 0,
  }));
  const setView = (v: VolumeView) => {
    setViewState(v);
    store("motli.view", { mode: v.mode });
  };
  const volumeBoard = game.table.boards.find(isVolumeBoard);

  // typing works anywhere, as in the cli and tui
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      // only showing the board, there's nothing to type
      if (paused || game.watching || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (game.handOver) {
        if (e.key === "Enter") {
          game.reveal();
          e.preventDefault();
        }
        return;
      }
      switch (e.key) {
        case "Enter":
          game.submit();
          break;
        case "Backspace":
          game.backspace();
          break;
        case "Escape":
          if (game.input) {
            game.clearInput();
          } else {
            game.recall();
          }
          break;
        case "ArrowUp":
          game.history(-1);
          break;
        case "ArrowDown":
          game.history(1);
          break;
        case "`":
          if (game.input.startsWith("/")) {
            // part of a command, e.g. a chat message
            game.type(e.key);
          } else if (game.canShuffle) {
            game.command("/shuffle");
          }
          break;
        default:
          if (e.key.length === 1) {
            game.type(e.key);
          } else {
            return;
          }
      }
      e.preventDefault();
    },
    [game, paused],
  );
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  return (
    <div className="app">
      <TopBar game={game} skin={skin} setSkin={setSkin} onNewGame={onNewGame} />
      <main className="stage">
        <div className="table-area">
          {skin === "tabletop" ? (
            <Suspense
              fallback={<div className="splash">{say("app.settingTable")}</div>}
            >
              <Table3D game={game} view={view} />
            </Suspense>
          ) : (
            <FlatTable game={game} view={view} skin={skin} />
          )}
          {volumeBoard && (
            <ViewControls board={volumeBoard} view={view} setView={setView} />
          )}
          {game.lastScore && (
            <div
              key={game.lastScore.id}
              className="score-pop"
              aria-live="polite"
            >
              +{game.lastScore.points}
            </div>
          )}
        </div>
        <SidePanel game={game} />
      </main>
      <CommandBar game={game} />
      {game.showHelp && <HelpPanel game={game} />}
      {game.handOver && (
        <HandOver name={game.handOver} onReveal={game.reveal} />
      )}
    </div>
  );
}
