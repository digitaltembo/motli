import { useEffect, useState } from "react";
import { DIFFICULTY_NAMES, NetSession, PeerInfo } from "@motli/core";
import { Hosting, Joining, Seat } from "../net/online";
import { CodeError } from "../net/codes";
import { say, sayNodes } from "../text";

export type LobbyState =
  | { kind: "host"; hosting: Hosting; players: number }
  | { kind: "join"; joining: Joining; session?: NetSession };

/** Swaps codes with the other players, and waits for everyone to join */
export function Lobby({
  lobby,
  error,
  onCancel,
}: {
  lobby: LobbyState;
  error?: string;
  onCancel: () => void;
}) {
  const session = lobby.kind === "host" ? lobby.hosting.session : lobby.session;
  const players = usePlayers(session);
  return (
    <div className="overlay">
      <section className="card lobby" aria-label={say("lobby.label")}>
        {lobby.kind === "host" ? (
          <>
            <h2>{say("lobby.invite")}</h2>
            <p className="hint">
              {sayNodes("lobby.inviteHint", {
                command: <code>npm run tui -- --join &lt;code&gt;</code>,
              })}
            </p>
            {Array.from({ length: lobby.players - 1 }, (_, i) => (
              <SeatCard key={i} number={i + 2} hosting={lobby.hosting} />
            ))}
          </>
        ) : (
          <>
            <h2>{say("lobby.joining")}</h2>
            <p className="hint">{say("lobby.sendReply")}</p>
            <CodeBox
              code={lobby.joining.reply}
              label={say("lobby.yourReply")}
            />
            {!session && (
              <p className="status" aria-live="polite">
                {say("lobby.waitingForHost")}
              </p>
            )}
          </>
        )}
        {players && (
          <p className="status" aria-live="polite">
            {say("lobby.who", {
              status:
                players.expected > 0 && players.list.length >= players.expected
                  ? say("lobby.everyone")
                  : say("lobby.waiting", {
                      joined: players.list.length,
                      expected: players.expected || "?",
                    }),
              names: players.list.map((p) => p.name).join(", "),
            })}
          </p>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text-button" onClick={onCancel}>
            {say("lobby.cancel")}
          </button>
        </div>
      </section>
    </div>
  );
}

/** Who's joined so far, as the host announces it */
function usePlayers(session?: NetSession) {
  const [players, setPlayers] = useState<{
    list: PeerInfo[];
    expected: number;
  }>();
  useEffect(() => {
    if (!session) {
      return;
    }
    if (session.players.length) {
      setPlayers({ list: session.players, expected: session.expected });
    }
    return session.addTypedListener("lobby", ({ players, expected }) =>
      setPlayers({ list: players, expected }),
    );
  }, [session]);
  return players;
}

/** One invited seat: its invite code, and where to paste the player's reply */
function SeatCard({ number, hosting }: { number: number; hosting: Hosting }) {
  const [seat, setSeat] = useState<Seat>();
  const [reply, setReply] = useState("");
  const [status, setStatus] = useState<
    "inviting" | "waiting" | "connecting" | "joined" | "computer"
  >("inviting");
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    hosting.invite().then(
      (s) => {
        if (live) {
          setSeat(s);
          setStatus("waiting");
        } else {
          s.invite.cancel();
        }
      },
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [hosting]);

  const addComputer = (difficulty: (typeof DIFFICULTY_NAMES)[number]) => {
    seat?.invite.cancel();
    hosting.addComputer(difficulty);
    setStatus("computer");
    setError(undefined);
  };

  const connect = async () => {
    if (!seat) {
      return;
    }
    setStatus("connecting");
    setError(undefined);
    try {
      await seat.accept(reply);
      setStatus("joined");
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof CodeError) {
        // a bad paste: the invite still stands
        setStatus("waiting");
        return;
      }
      // the connection failed, which uses up the invite: make a new one
      setStatus("inviting");
      setReply("");
      setSeat(await hosting.invite());
      setStatus("waiting");
    }
  };

  return (
    <div className={`seat ${status}`}>
      <h3>
        {say("seat.title", { number })}
        <span className="seat-status">
          {status === "waiting" ? "" : say(`seat.${status}`)}
        </span>
      </h3>
      {seat && status !== "joined" && status !== "computer" && (
        <>
          <CodeBox
            code={seat.invite.code}
            label={say("seat.inviteCode", { number })}
          />
          <form
            className="reply"
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <label>
              <span className="visually-hidden">
                {say("seat.replyLabel", { number })}
              </span>
              <input
                className="code"
                placeholder={say("seat.replyPlaceholder", { number })}
                spellCheck={false}
                value={reply}
                disabled={status === "connecting"}
                onChange={(e) => setReply(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="text-button"
              disabled={!reply.trim() || status === "connecting"}
            >
              {say("seat.connect")}
            </button>
          </form>
        </>
      )}
      {status !== "joined" && status !== "computer" && (
        <p className="seat-computer">
          {say("seat.orComputer")}{" "}
          {DIFFICULTY_NAMES.map((d) => (
            <button
              key={d}
              type="button"
              className="text-button"
              disabled={status === "connecting"}
              onClick={() => addComputer(d)}
            >
              {say(`difficulty.${d}`)}
            </button>
          ))}
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

/** A code to send to someone, with a button to copy it */
function CodeBox({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-box">
      <textarea
        className="code"
        aria-label={label}
        readOnly
        rows={3}
        value={code}
        onFocus={(e) => e.target.select()}
      />
      <button
        type="button"
        className="text-button"
        onClick={() =>
          navigator.clipboard.writeText(code).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => setCopied(false),
          )
        }
      >
        {say(copied ? "code.copied" : "code.copy")}
      </button>
    </div>
  );
}
