import { useEffect, useState } from "react";
import { NetSession, PeerInfo } from "@motli/core";
import { Hosting, Joining, Seat } from "../net/online";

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
      <section className="card lobby" aria-label="Online game">
        {lobby.kind === "host" ? (
          <>
            <h2>Invite players</h2>
            <p className="hint">
              Send each player an invite code. They join from this page (Join
              online), or a terminal (
              <code>npm run tui -- --join &lt;code&gt;</code>
              ), and send you back a reply code to paste here.
            </p>
            {Array.from({ length: lobby.players - 1 }, (_, i) => (
              <SeatCard key={i} number={i + 2} hosting={lobby.hosting} />
            ))}
          </>
        ) : (
          <>
            <h2>Joining</h2>
            <p className="hint">
              Send this reply code back to the host, for them to paste.
            </p>
            <CodeBox code={lobby.joining.reply} label="Your reply code" />
            {!session && (
              <p className="status" aria-live="polite">
                Waiting for the host to paste it…
              </p>
            )}
          </>
        )}
        {players && (
          <p className="status" aria-live="polite">
            {players.expected > 0 && players.list.length >= players.expected
              ? "Everyone's here. Dealing…"
              : `Waiting for players (${players.list.length}/${players.expected || "?"})`}
            : {players.list.map((p) => p.name).join(", ")}
          </p>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text-button" onClick={onCancel}>
            Cancel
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
    "inviting" | "waiting" | "connecting" | "joined"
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
      if (/^That/.test((e as Error).message)) {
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
        Player {number}
        <span className="seat-status">
          {
            {
              inviting: "making an invite…",
              waiting: "",
              connecting: "connecting…",
              joined: "joined ✓",
            }[status]
          }
        </span>
      </h3>
      {seat && status !== "joined" && (
        <>
          <CodeBox
            code={seat.invite.code}
            label={`Invite code for player ${number}`}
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
                Player {number}&apos;s reply code
              </span>
              <input
                className="code"
                placeholder={`Paste player ${number}'s reply code`}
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
              Connect
            </button>
          </form>
        </>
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
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
