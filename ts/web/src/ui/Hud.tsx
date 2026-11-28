import { useEffect, useRef, useState } from "react";
import { sound } from "../audio/sound";
import { isSpelling } from "../game/model";
import { Game } from "../game/useGame";
import { Skin, SKINS } from "./skins";
import { say, sayNodes } from "../text";

const gameName = (state: Game["state"]) => state.info?.name ?? state.game ?? "";

/** A daily puzzle's day (YYYY-MM-DD), e.g. "Nov 15" */
const formatDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
};

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

export function TopBar({
  game,
  skin,
  setSkin,
  onNewGame,
}: {
  game: Game;
  skin: Skin;
  setSkin: (s: Skin) => void;
  onNewGame: () => void;
}) {
  const { state } = game;
  const [muted, setMuted] = useState(sound.muted);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          m
        </span>
        <span className="game-name">{gameName(state)}</span>
        {state.daily && (
          <span className="daily-tag">
            {say("top.daily", { day: formatDay(state.daily) })}
          </span>
        )}
        {state.shared && (
          <span
            className="daily-tag"
            title={say("top.sharedHint", {
              number: state.shared.number,
              of: state.shared.of,
              from: new Date(state.shared.from).toLocaleString(),
              until: new Date(state.shared.until).toLocaleString(),
            })}
          >
            {say("top.shared", {
              number: state.shared.number,
              of: state.shared.of,
              until: new Date(state.shared.until).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              }),
            })}
          </span>
        )}
        {game.timeLeft != null && (
          <span className={`timer ${game.timeLeft <= 10 ? "urgent" : ""}`}>
            {formatTime(game.timeLeft)}
          </span>
        )}
      </div>
      <div className="scores" aria-label={say("top.scores")}>
        {state.players ? (
          state.players.map((p, i) => (
            <span
              key={p.name}
              className={`score ${i === state.turn && !state.over && !state.simultaneous ? "current" : ""}`}
            >
              {sayNodes("top.playerScore", {
                name: p.name,
                score: <b>{p.score.value}</b>,
              })}
            </span>
          ))
        ) : (
          <span className="score">
            {sayNodes("top.score", { score: <b>{state.score.value}</b> })}
          </span>
        )}
      </div>
      <div className="controls">
        <label className="skin-picker">
          <span className="visually-hidden">{say("top.theme")}</span>
          <select
            id="skin"
            value={skin}
            onChange={(e) => setSkin(e.target.value as Skin)}
          >
            {SKINS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="icon-button"
          aria-pressed={muted}
          title={say(muted ? "top.unmute" : "top.mute")}
          onClick={() => {
            sound.setMuted(!muted);
            setMuted(!muted);
            if (muted) {
              sound.play("place");
            }
          }}
        >
          {muted ? <SpeakerOff /> : <SpeakerOn />}
        </button>
        <button
          className="icon-button"
          title={say("top.help")}
          onClick={game.toggleHelp}
        >
          ?
        </button>
        <button className="text-button" onClick={onNewGame}>
          {say("top.newGame")}
        </button>
      </div>
    </header>
  );
}

const SpeakerOn = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    <path
      d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      strokeLinecap="round"
    />
  </svg>
);
const SpeakerOff = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    <path
      d="M16.5 9.5l5 5m0-5l-5 5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/** The line being typed, shown as tiles while spelling, with the buttons to act on it */
export function CommandBar({ game }: { game: Game }) {
  const { input, pending, state, segments } = game;
  // a real, hidden text field, as touch screens bring up a keyboard only for one; keys
  // typed with a keyboard reach the game from the window's keydown (which keeps them out
  // of the field), but a touch keyboard's often come only as changes to its text
  const keys = useRef<HTMLInputElement>(null);
  const sync = (text: string) => {
    let same = 0;
    while (
      same < text.length &&
      same < input.length &&
      text[same] === input[same]
    ) {
      same++;
    }
    for (let i = same; i < input.length; i++) {
      game.backspace();
    }
    if (same < text.length) {
      game.type(text.slice(same));
    }
  };
  if (game.watching) {
    return (
      <footer className="command-bar watching">
        <div className="prompt" aria-live="polite">
          <span className="placeholder">
            {game.waitingFor
              ? say("command.watchingTurn", { name: game.waitingFor })
              : say("command.watching")}
          </span>
        </div>
        <div className="actions">
          {state.over && (
            <button className="text-button" onClick={game.replay}>
              {say("command.replay")}
            </button>
          )}
        </div>
      </footer>
    );
  }
  // a word being spelled is shown as tiles, in every game
  const spelling = isSpelling(input);
  const canPlay = input.trim() !== "" || pending.length > 0;
  return (
    <footer className="command-bar">
      <div
        className="prompt"
        aria-live="polite"
        onClick={(e) => {
          // tapping the line brings up a touch screen's keyboard, but not over its tiles
          if (!(e.target as HTMLElement).closest("button")) {
            keys.current?.focus({ preventScroll: true });
          }
        }}
      >
        <input
          ref={keys}
          className="keys"
          type="text"
          value={input}
          onChange={(e) => sync(e.currentTarget.value)}
          aria-label={say("command.spell")}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="send"
        />
        <span className="caret-mark" aria-hidden="true">
          &gt;
        </span>
        {spelling ? (
          <span className="tray">
            {segments.map((seg, i) => (
              <button
                key={i}
                type="button"
                className="tray-tile"
                title={say("command.takeOut")}
                onClick={() => game.removeSegment(i)}
              >
                {seg.text.toUpperCase()}
              </button>
            ))}
          </span>
        ) : (
          <span className="typed">{input}</span>
        )}
        <span className="cursor" aria-hidden="true" />
        {!input && (
          <span className="placeholder">
            {game.waitingFor && pending.length === 0
              ? say("command.waitingFor", { name: game.waitingFor })
              : pending.length > 0
                ? say("command.placed", { count: pending.length })
                : say(
                    game.mode === "place"
                      ? "command.place"
                      : game.mode === "select"
                        ? "command.select"
                        : "command.spell",
                  )}
          </span>
        )}
      </div>
      <div className="actions">
        {pending.length > 0 && (
          <button className="text-button" onClick={game.recall}>
            {say("command.recall")}
          </button>
        )}
        {state.over && (
          <button className="text-button" onClick={game.replay}>
            {say("command.replay")}
          </button>
        )}
        {game.canShuffle && (
          <button
            className="text-button"
            onClick={() => game.command("/shuffle")}
          >
            {say("command.shuffle")}
          </button>
        )}
        <button
          className="play-button"
          disabled={!canPlay || state.over || game.waitingFor != null}
          onClick={game.submit}
        >
          {say(pending.length > 0 && !input ? "command.play" : "command.enter")}
        </button>
      </div>
    </footer>
  );
}

/** Messages, problems, choices, and lists of words */
export function SidePanel({ game }: { game: Game }) {
  const { state, table } = game;
  const end = useRef<HTMLDivElement>(null);
  // on a small screen the panel folds down to its latest message, to leave the board room
  // beside a touch keyboard; choices to make open it
  const [open, setOpen] = useState(false);
  const choosing = (state.choices ?? []).length > 0;
  useEffect(() => {
    if (choosing) {
      setOpen(true);
    }
  }, [choosing]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [game.log, state.choices, open]);
  const latest = state.over
    ? say("side.gameOver")
    : game.log[game.log.length - 1]?.text;
  const latestKind = state.over
    ? "message"
    : game.log[game.log.length - 1]?.kind;
  return (
    <aside className={`side ${open ? "open" : ""}`}>
      <button
        type="button"
        className="side-toggle"
        aria-expanded={open}
        title={say(open ? "side.hideLog" : "side.showLog")}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`latest log-${latestKind ?? "message"}`}>
          {latest ?? ""}
        </span>
        <span className="chevron" aria-hidden="true">
          {open ? "▾" : "▴"}
        </span>
      </button>
      {table.counts.length > 0 && (
        <div className="counts">
          {table.counts.map((c) => (
            <span key={c.title} className="count">
              {sayNodes("side.count", {
                count: <b>{c.count}</b>,
                title: c.title,
              })}
            </span>
          ))}
        </div>
      )}
      {table.lists.map((list) => (
        <section key={list.name} className="word-list">
          <h2>{list.display?.title ?? list.name}</h2>
          <ul>
            {list.tiles.map((tile) => (
              <li
                key={tile.id}
                className={tile.colors.length > 0 ? "found" : ""}
              >
                {tile.values.join("")}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="log" role="log">
        {game.log.map((entry) => (
          <p key={entry.id} className={`log-${entry.kind}`}>
            {entry.text}
          </p>
        ))}
        {choosing && (
          <div className="choices">
            {state.choices!.map((choice, i) => (
              <button key={choice.input} onClick={() => game.choose(i)}>
                {sayNodes("side.choice", {
                  number: <b>{i + 1}</b>,
                  choice: choice.input,
                })}
              </button>
            ))}
          </div>
        )}
        {state.over && <p className="log-message">{say("side.gameOver")}</p>}
        <div ref={end} />
      </div>
    </aside>
  );
}

export function HelpPanel({ game }: { game: Game }) {
  const text = [
    game.state.info?.instructions,
    say("help.commands"),
    game.online && say("help.chat"),
  ]
    .filter(Boolean)
    .join("\n\n");
  return (
    <div className="overlay" onClick={game.toggleHelp}>
      <div
        className="card help"
        role="dialog"
        aria-label={say("top.help")}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{say("help.title", { game: gameName(game.state) })}</h2>
        <pre>{text}</pre>
        <p className="hint">
          {say("help.typing")}
          {game.mode === "place" && say("help.drag")}
        </p>
        <button className="play-button" onClick={game.toggleHelp}>
          {say("help.gotIt")}
        </button>
      </div>
    </div>
  );
}

export function HandOver({
  name,
  onReveal,
}: {
  name: string;
  onReveal: () => void;
}) {
  return (
    <div className="overlay">
      <div
        className="card handover"
        role="dialog"
        aria-label={say("handOver.label")}
      >
        <p className="eyebrow">{say("handOver.eyebrow")}</p>
        <h2>{say("handOver.title", { name })}</h2>
        <p>{say("handOver.hidden")}</p>
        <button className="play-button" autoFocus onClick={onReveal}>
          {say("handOver.reveal", { name })}
        </button>
      </div>
    </div>
  );
}
