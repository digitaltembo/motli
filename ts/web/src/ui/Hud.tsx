import { useEffect, useRef, useState } from "react";
import { help } from "@motli/labels";
import { sound } from "../audio/sound";
import { isSpelling } from "../game/model";
import { GAMES } from "../game/setup";
import { Game } from "../game/useGame";
import { Skin, SKINS } from "./skins";

const gameName = (id?: string) =>
  GAMES.find((g) => g.id === id)?.name ?? id ?? "";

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
        <span className="game-name">{gameName(state.game)}</span>
        {game.timeLeft != null && (
          <span className={`timer ${game.timeLeft <= 10 ? "urgent" : ""}`}>
            {formatTime(game.timeLeft)}
          </span>
        )}
      </div>
      <div className="scores" aria-label="Scores">
        {state.players ? (
          state.players.map((p, i) => (
            <span
              key={p.name}
              className={`score ${i === state.turn && !state.over && !state.simultaneous ? "current" : ""}`}
            >
              {p.name} <b>{p.score.value}</b>
            </span>
          ))
        ) : (
          <span className="score">
            score <b>{state.score.value}</b>
          </span>
        )}
      </div>
      <div className="controls">
        <label className="skin-picker">
          <span className="visually-hidden">Theme</span>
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
          title={muted ? "Turn sound on" : "Mute"}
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
          title="How to play"
          onClick={game.toggleHelp}
        >
          ?
        </button>
        <button className="text-button" onClick={onNewGame}>
          New game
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
  // a word being spelled is shown as tiles, in every game
  const spelling = isSpelling(input);
  const canPlay = input.trim() !== "" || pending.length > 0;
  return (
    <footer className="command-bar">
      <div className="prompt" aria-live="polite">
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
                title="Take this letter out"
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
              ? `Waiting for ${game.waitingFor}…`
              : pending.length > 0
                ? `${pending.length} tile${pending.length > 1 ? "s" : ""} placed. Press Enter or Play.`
                : game.mode === "place"
                  ? "Type a word, or drag tiles onto the board"
                  : game.mode === "select"
                    ? "Drag from a word's first letter to its last"
                    : "Type, or tap tiles, to spell a word"}
          </span>
        )}
      </div>
      <div className="actions">
        {pending.length > 0 && (
          <button className="text-button" onClick={game.recall}>
            Recall
          </button>
        )}
        {game.canShuffle && (
          <button
            className="text-button"
            onClick={() => game.command("/shuffle")}
          >
            Shuffle
          </button>
        )}
        <button
          className="play-button"
          disabled={!canPlay || state.over || game.waitingFor != null}
          onClick={game.submit}
        >
          {pending.length > 0 && !input ? "Play" : "Enter"}
        </button>
      </div>
    </footer>
  );
}

/** Messages, problems, choices, and lists of words */
export function SidePanel({ game }: { game: Game }) {
  const { state, table } = game;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [game.log, state.choices]);
  return (
    <aside className="side">
      {table.counts.length > 0 && (
        <div className="counts">
          {table.counts.map((c) => (
            <span key={c.title} className="count">
              <b>{c.count}</b> {c.title}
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
        {(state.choices ?? []).length > 0 && (
          <div className="choices">
            {state.choices!.map((choice, i) => (
              <button key={choice.input} onClick={() => game.choose(i)}>
                <b>{i + 1}</b> {choice.input}
              </button>
            ))}
          </div>
        )}
        {state.over && (
          <p className="log-message">
            Game over. Start a new game from the top bar.
          </p>
        )}
        <div ref={end} />
      </div>
    </aside>
  );
}

export function HelpPanel({ game }: { game: Game }) {
  const text = help(game.state.game).replace(
    "Commands: /help, /exit",
    "Commands: /help, /new",
  );
  return (
    <div className="overlay" onClick={game.toggleHelp}>
      <div
        className="card help"
        role="dialog"
        aria-label="How to play"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>How to play {gameName(game.state.game)}</h2>
        <pre>{text}</pre>
        <p className="hint">
          Typing works anywhere: letters, Enter to play, Backspace, Esc to clear
          or recall tiles, ↑/↓ for earlier inputs.
          {game.mode === "place" &&
            " Or drag tiles onto the board and press Play."}
        </p>
        <button className="play-button" onClick={game.toggleHelp}>
          Got it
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
      <div className="card handover" role="dialog" aria-label="Next player">
        <p className="eyebrow">Next turn</p>
        <h2>Pass to {name}</h2>
        <p>Your tiles stay hidden until you're ready.</p>
        <button className="play-button" autoFocus onClick={onReveal}>
          I'm {name}: show my tiles
        </button>
      </div>
    </div>
  );
}
