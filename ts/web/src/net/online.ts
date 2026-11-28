import {
  Channel,
  channelPair,
  ClientMessage,
  ComputerPeer,
  DifficultyName,
  NetSession,
  Relay,
  ServerMessage,
} from "@motli/core";
import { Corpus, gameConfig, GameOptions, onlineGame } from "../game/setup";
import { acceptInvite, createInvite, IceOpts, Invite } from "./webrtc";
import {
  enterLobby,
  LobbyHost,
  openLobby,
  tidyCode,
  withServerIce,
} from "./server";
import { say } from "../text";

/**
 * Online games, with each player at their own screen: in a browser, or a terminal running
 * the cli or tui. The host runs the relay that orders everyone's plays, and invites each
 * other player with a code; they answer with a reply code for the host to paste back.
 *
 * With a motli server (go/server) to meet at, the host can open a lobby instead: players join
 * with its short code (and password, if it has one), and the invite and reply codes are
 * swapped through the server, without anyone copying them (or by scanning its QR code).
 *
 * The host can also just show the board (`watch`), e.g. on a television, without playing:
 * every player joins from their own screen, and the host's screen follows the game
 */

const factory = (corpus: Corpus) => (config: unknown) =>
  onlineGame(corpus, config);

/** One seat the host has invited a player to */
export type Seat = {
  invite: Invite;
  /** Connects with the player's reply code; once connected, the player has joined */
  accept: (reply: string) => Promise<void>;
};

export type Hosting = {
  session: NetSession;
  /** Whether the host is only showing the board, not playing */
  watching: boolean;
  /** Seats for other players to take: every seat, when the host is only showing the board */
  seats: number;
  /** A fresh invite for a seat, e.g. after connecting with the last one failed */
  invite: () => Promise<Seat>;
  /** Seats a computer player instead, which joins like anyone else */
  addComputer: (difficulty: DifficultyName) => void;
  /** The lobby players can join by code, if one was opened */
  lobby?: { code: string; password?: string };
  /** Why the lobby couldn't be opened, if it was wanted (players can still be invited by hand) */
  lobbyError?: string;
  close: () => void;
};

/**
 * Hosts a game for this many players (this one included, unless it's only showing the board,
 * with `watch`), in a lobby if one's wanted
 */
export async function host(
  corpus: Corpus,
  opts: GameOptions,
  name: string,
  players: number,
  ice: IceOpts,
  lobbyOpts?: { password?: string },
  watch = false,
): Promise<Hosting> {
  const config = gameConfig(corpus, opts);
  // check the settings work before anyone is invited
  await onlineGame(corpus, config);
  const relay = new Relay({ players, config });
  const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
  relay.connect(relaySide);
  const session = new NetSession(mine, factory(corpus), name, { watch });
  const seats = watch ? players : players - 1;
  const open: { cancel: () => void }[] = [];

  let lobby: LobbyHost | undefined;
  let lobbyError: string | undefined;
  if (lobbyOpts) {
    try {
      lobby = await openLobby({
        password: lobbyOpts.password,
        info: { game: opts.game, players },
      });
      open.push({ cancel: () => lobby?.close() });
    } catch (e) {
      lobbyError = (e as Error).message;
    }
  }
  const iceFor = withServerIce(ice, lobby?.ice);

  // seats taken, by players connected and computers: once they're all taken, the lobby closes
  let filled = 0;
  const fill = () => {
    filled++;
    if (filled >= seats) {
      lobby?.close();
    }
  };
  const connect = (channel: Channel<ServerMessage, ClientMessage>) => {
    open.push({ cancel: () => channel.close() });
    relay.connect(channel);
    fill();
  };

  if (lobby) {
    // each player who joins the lobby gets an invite, and is connected with their reply
    const waiting = new Map<number, Invite>();
    const l = lobby;
    l.onPeer(async (peer) => {
      if (filled >= seats) {
        l.kick(peer);
        return;
      }
      try {
        const invite = await createInvite(iceFor);
        open.push(invite);
        waiting.set(peer, invite);
        l.signal(peer, invite.code);
      } catch {
        l.kick(peer);
      }
    });
    l.onSignal(async (peer, reply) => {
      const invite = waiting.get(peer);
      if (!invite) {
        return;
      }
      waiting.delete(peer);
      try {
        connect(await invite.accept<ServerMessage, ClientMessage>(reply));
      } catch {
        invite.cancel();
        l.kick(peer);
      }
    });
    // a player who leaves before replying won't need their invite
    l.onGone((peer) => {
      waiting.get(peer)?.cancel();
      waiting.delete(peer);
    });
  }

  return {
    session,
    watching: watch,
    seats,
    lobby: lobby && { code: lobby.code, password: lobbyOpts?.password },
    lobbyError,
    addComputer: (difficulty) => {
      const computer = new ComputerPeer(relay, factory(corpus), {
        name: say("seat.computerName", {
          difficulty: say(`difficulty.${difficulty}`),
        }),
        difficulty,
      });
      open.push({ cancel: () => computer.close() });
      fill();
    },
    invite: async () => {
      const invite = await createInvite(iceFor);
      open.push(invite);
      return {
        invite,
        accept: async (reply) => {
          connect(await invite.accept<ServerMessage, ClientMessage>(reply));
        },
      };
    },
    close: () => {
      session.close();
      open.forEach((o) => o.cancel());
    },
  };
}

export type Joining = {
  /** For the host to paste, when joining with an invite code */
  reply?: string;
  /** The lobby joined, when joining by its code */
  lobby?: string;
  /** The session, once the host has pasted the reply code and the connection is open */
  session: Promise<NetSession>;
  close: () => void;
};

/** Joins a game with the host's invite code */
export async function join(
  corpus: Corpus,
  code: string,
  name: string,
  ice: IceOpts,
): Promise<Joining> {
  const { reply, channel, cancel } = await acceptInvite<
    ClientMessage,
    ServerMessage
  >(code, ice);
  let opened: Channel<ClientMessage, ServerMessage> | undefined;
  let session: NetSession | undefined;
  return {
    reply,
    session: channel.then((c) => {
      opened = c;
      session = new NetSession(c, factory(corpus), name);
      return session;
    }),
    close: () => {
      session?.close();
      opened?.close();
      cancel();
    },
  };
}

/** Joins a game by its lobby's code: the invite and reply are swapped through the server */
export async function joinLobby(
  corpus: Corpus,
  code: string,
  password: string | undefined,
  name: string,
  ice: IceOpts,
): Promise<Joining> {
  const guest = await enterLobby(code, password);
  let closed = false;
  let cancel: (() => void) | undefined;
  let opened: Channel<ClientMessage, ServerMessage> | undefined;
  let session: NetSession | undefined;
  return {
    lobby: tidyCode(code),
    session: guest.invite.then(async (invite) => {
      const accepted = await acceptInvite<ClientMessage, ServerMessage>(
        invite,
        withServerIce(ice, guest.ice),
      );
      cancel = accepted.cancel;
      guest.signal(accepted.reply);
      opened = await accepted.channel;
      // connected: the lobby has done its job
      guest.close();
      if (closed) {
        opened.close();
        throw new Error(say("online.left"));
      }
      session = new NetSession(opened, factory(corpus), name);
      return session;
    }),
    close: () => {
      closed = true;
      session?.close();
      opened?.close();
      cancel?.();
      guest.close();
    },
  };
}
