import { useEffect, useState } from "react";
import { DIFFICULTY_NAMES, NetSession, PeerInfo } from "@motli/core";
import { Hosting, Joining, Seat } from "../net/online";
import { CodeError } from "../net/codes";
import { linksAreLocal, lobbyJoinUrl, lobbyLink } from "../net/server";
import { inviteLink } from "../net/links";
import { isCode } from "@motli/core";
import { QrCode } from "./QrCode";
import { QrScanner } from "./QrScanner";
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
          <HostLobby
            lobby={lobby}
            joined={players?.list.length ?? (lobby.hosting.watching ? 0 : 1)}
          />
        ) : lobby.joining.lobby ? (
          <>
            <h2>{say("lobby.joining")}</h2>
            <p className="hint">
              {say("lobby.joinedLobby", { code: lobby.joining.lobby })}
            </p>
            {!session && (
              <p className="status" aria-live="polite">
                {say("lobby.connectingToHost")}
              </p>
            )}
          </>
        ) : (
          <>
            <h2>{say("lobby.joining")}</h2>
            <p className="hint">{say("lobby.sendReply")}</p>
            {lobby.joining.reply && !session && (
              <figure className="lobby-qr">
                <QrCode
                  text={lobby.joining.reply}
                  label={say("lobby.replyQrLabel")}
                />
              </figure>
            )}
            <CodeBox
              code={lobby.joining.reply ?? ""}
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

/**
 * The host's side: the lobby's code for players to join with, if there's a lobby, and
 * otherwise (or if they'd rather) a seat for each player to invite by hand
 */
function HostLobby({
  lobby,
  joined,
}: {
  lobby: Extract<LobbyState, { kind: "host" }>;
  /** Players in the game so far, the host included (unless it's only showing the board) */
  joined: number;
}) {
  const { hosting, players } = lobby;
  const [byHand, setByHand] = useState(false);
  // the host is player 1, unless it's only showing the board
  const first = hosting.watching ? 1 : 2;
  const seats = Array.from({ length: hosting.seats }, (_, i) => (
    <SeatCard key={i} number={i + first} hosting={hosting} />
  ));
  const watchingHint = hosting.watching && (
    <p className="hint">{say("lobby.watchingHint")}</p>
  );
  const handHint = (
    <p className="hint">
      {sayNodes("lobby.inviteHint", {
        command: <code>npm run tui -- --join &lt;code&gt;</code>,
      })}
    </p>
  );
  if (!hosting.lobby) {
    return (
      <>
        <h2>{say("lobby.invite")}</h2>
        {watchingHint}
        {hosting.lobbyError && (
          <p className="form-error">
            {say("lobby.couldntOpen", { error: hosting.lobbyError })}
          </p>
        )}
        {handHint}
        {seats}
      </>
    );
  }
  const joinUrl = lobbyJoinUrl(hosting.lobby.code, hosting.lobby.password);
  return (
    <>
      <h2>{say("lobby.invite")}</h2>
      {watchingHint}
      {joined < players && (
        <figure className="lobby-qr">
          <QrCode text={joinUrl} label={say("lobby.qrLabel")} />
          <figcaption className="hint">
            {say(
              hosting.lobby.password ? "lobby.qrHintPassword" : "lobby.qrHint",
            )}
            {linksAreLocal() && (
              <span className="form-error"> {say("lobby.qrLocal")}</span>
            )}
          </figcaption>
        </figure>
      )}
      <p className="hint">
        {sayNodes("lobby.codeHint", {
          command: (
            <code>npm run tui -- --join {lobbyLink(hosting.lobby.code)}</code>
          ),
        })}
      </p>
      <CodeBox code={hosting.lobby.code} label={say("lobby.code")} short />
      {hosting.lobby.password && (
        <p className="hint">
          {say("lobby.password", { password: hosting.lobby.password })}
        </p>
      )}
      {joined < players && (
        <p className="seat-computer">
          {say("seat.orComputer")}{" "}
          {DIFFICULTY_NAMES.map((d) => (
            <button
              key={d}
              type="button"
              className="text-button"
              onClick={() => hosting.addComputer(d)}
            >
              {say(`difficulty.${d}`)}
            </button>
          ))}
        </p>
      )}
      <details
        className="by-hand"
        onToggle={(e) => setByHand((e.target as HTMLDetailsElement).open)}
      >
        <summary>{say("lobby.byHand")}</summary>
        {/* invites are only made once asked for, since each holds a connection open */}
        {byHand && (
          <>
            {handHint}
            {seats}
          </>
        )}
      </details>
    </>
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
  const [scanning, setScanning] = useState(false);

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

  const connect = async (code = reply) => {
    if (!seat) {
      return;
    }
    setStatus("connecting");
    setError(undefined);
    try {
      await seat.accept(code);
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
          <figure className="lobby-qr seat-qr">
            <QrCode
              text={inviteLink(seat.invite.code)}
              label={say("seat.qrLabel", { number })}
            />
            <figcaption className="hint">{say("seat.qrHint")}</figcaption>
          </figure>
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
            <button
              type="button"
              className="text-button"
              disabled={status === "connecting"}
              onClick={() => setScanning(true)}
            >
              {say("seat.scanReply")}
            </button>
          </form>
          {scanning && (
            <QrScanner
              hint={say("seat.scanHint", { number })}
              onClose={() => setScanning(false)}
              onScan={(text) => {
                if (!isCode(text)) {
                  return false;
                }
                setScanning(false);
                setReply(text.trim());
                void connect(text.trim());
                return true;
              }}
            />
          )}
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
export function CodeBox({
  code,
  label,
  short,
}: {
  code: string;
  label: string;
  /** A few characters, to read out, rather than a long code to paste */
  short?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={short ? "code-box short" : "code-box"}>
      {short ? (
        <input
          className="code lobby-code"
          aria-label={label}
          readOnly
          value={code}
          onFocus={(e) => e.target.select()}
        />
      ) : (
        <textarea
          className="code"
          aria-label={label}
          readOnly
          rows={3}
          value={code}
          onFocus={(e) => e.target.select()}
        />
      )}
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
