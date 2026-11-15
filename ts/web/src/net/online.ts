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
import { say } from "../text";

/**
 * Online games, with each player at their own screen: in a browser, or a terminal running
 * the cli or tui. The host runs the relay that orders everyone's plays, and invites each
 * other player with a code; they answer with a reply code for the host to paste back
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
  /** A fresh invite for a seat, e.g. after connecting with the last one failed */
  invite: () => Promise<Seat>;
  /** Seats a computer player instead, which joins like anyone else */
  addComputer: (difficulty: DifficultyName) => void;
  close: () => void;
};

/** Hosts a game for this many players (this one included) */
export async function host(
  corpus: Corpus,
  opts: GameOptions,
  name: string,
  players: number,
  ice: IceOpts,
): Promise<Hosting> {
  const config = gameConfig(corpus, opts);
  // check the settings work before anyone is invited
  await onlineGame(corpus, config);
  const relay = new Relay({ players, config });
  const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
  relay.connect(relaySide);
  const session = new NetSession(mine, factory(corpus), name);
  const open: { cancel: () => void }[] = [];
  return {
    session,
    addComputer: (difficulty) => {
      const computer = new ComputerPeer(relay, factory(corpus), {
        name: say("seat.computerName", {
          difficulty: say(`difficulty.${difficulty}`),
        }),
        difficulty,
      });
      open.push({ cancel: () => computer.close() });
    },
    invite: async () => {
      const invite = await createInvite(ice);
      open.push(invite);
      return {
        invite,
        accept: async (reply) => {
          const channel = await invite.accept<ServerMessage, ClientMessage>(
            reply,
          );
          open.push({ cancel: () => channel.close() });
          relay.connect(channel);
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
  /** For the host to paste */
  reply: string;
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
