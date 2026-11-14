import { deflateRawSync, inflateRawSync } from "node:zlib";
import { RTCDataChannel, RTCPeerConnection } from "werift";
import type { Channel, Message } from "@motli/core";

/**
 * WebRTC data channels as motli channels, for playing across networks without a game
 * server. Peers connect in a star: the host runs the relay and opens one connection per
 * player. Connection details are swapped as copy-and-paste codes ("signaling"), so the only
 * servers involved are STUN (to learn your public address) and, on networks that block
 * direct connections, TURN (to relay traffic)
 */

export const DEFAULT_STUN = "stun:stun.l.google.com:19302";

export type IceOpts = {
  /** STUN server URLs */
  stun: string[];
  /** TURN server, for networks where peers can't reach each other directly */
  turn?: { urls: string; username?: string; credential?: string };
};

const CODE_PREFIX = "motli:";
/** Longest to wait for gathering addresses (e.g. when a STUN server can't be reached) */
const GATHER_TIMEOUT = 5000;
/** Longest to wait for a connection once both codes have been swapped */
const CONNECT_TIMEOUT = 30000;

type Description = { type: "offer" | "answer"; sdp: string };

/** Packs a session description into a code that's easy to copy and paste */
export function encodeCode(description: Description): string {
  const json = JSON.stringify({ t: description.type, s: description.sdp });
  return CODE_PREFIX + deflateRawSync(json).toString("base64url");
}

/** Unpacks a code made by `encodeCode`, checking it's the kind expected */
export function decodeCode(
  code: string,
  type: Description["type"],
): Description {
  const trimmed = code.trim().replace(/\s+/g, "");
  if (!trimmed.startsWith(CODE_PREFIX)) {
    throw new Error(
      `That isn't a motli code (they start with "${CODE_PREFIX}")`,
    );
  }
  let parsed: { t?: unknown; s?: unknown };
  try {
    parsed = JSON.parse(
      inflateRawSync(
        Buffer.from(trimmed.substring(CODE_PREFIX.length), "base64url"),
      ).toString("utf8"),
    );
  } catch {
    throw new Error("That code is damaged; copy the whole thing and try again");
  }
  if (parsed.t !== type || typeof parsed.s !== "string") {
    throw new Error(
      type === "offer"
        ? "That's a reply code; paste the host's invite code instead"
        : "That's an invite code; paste the reply code the player sent back",
    );
  }
  return { type, sdp: parsed.s };
}

export function isCode(text: string) {
  return text.trim().startsWith(CODE_PREFIX);
}

function peerConnection(ice: IceOpts) {
  return new RTCPeerConnection({
    iceServers: [
      ...ice.stun.map((urls) => ({ urls })),
      ...(ice.turn ? [ice.turn] : []),
    ],
  });
}

/** Waits until every address has been gathered, since codes carry all of them at once */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, GATHER_TIMEOUT);
    pc.iceGatheringStateChange.subscribe((state) => {
      if (state === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

function localCode(pc: RTCPeerConnection): string {
  const description = pc.localDescription;
  if (description == null) {
    throw new Error("No local description");
  }
  return encodeCode({
    type: description.type as Description["type"],
    sdp: description.sdp,
  });
}

/**
 * Resolves once the data channel is open, or rejects if the connection fails. A joining
 * player waits however long the host takes to paste their reply: their side starts checking
 * the connection as soon as it makes the reply, and those checks can fail (for the moment)
 * before the host has answered, so only the host gives up
 */
function opened(
  pc: RTCPeerConnection,
  dc: Promise<RTCDataChannel>,
  patient = false,
): Promise<RTCDataChannel> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (patient) {
        return;
      }
      pc.close();
      reject(
        new Error(
          "Couldn't connect. If you're on different networks, one of them may need a TURN server (--turn)",
        ),
      );
    }, CONNECT_TIMEOUT);
    pc.connectionStateChange.subscribe((state) => {
      if (state === "failed" && !patient) {
        clearTimeout(timer);
        reject(new Error("The connection failed"));
      }
    });
    dc.then((channel) => {
      const ready = () => {
        clearTimeout(timer);
        resolve(channel);
      };
      if (channel.readyState === "open") {
        ready();
      } else {
        channel.stateChanged.subscribe((state) => state === "open" && ready());
      }
    }, reject);
  });
}

/** A motli channel over an open data channel; closing it closes the whole connection */
export function dataChannel<Send extends Message, Receive>(
  pc: RTCPeerConnection,
  dc: RTCDataChannel,
): Channel<Send, Receive> {
  const closeHandlers: (() => void)[] = [];
  let closed = false;
  const onClosed = () => {
    if (!closed) {
      closed = true;
      closeHandlers.forEach((h) => h());
    }
  };
  dc.stateChanged.subscribe((state) => state === "closed" && onClosed());
  pc.connectionStateChange.subscribe(
    (state) => (state === "closed" || state === "failed") && onClosed(),
  );
  // messages can arrive before anyone listens (e.g. a player's join, sent as soon as their
  // side opens), and werift drops messages nobody is subscribed to, so hold them until then
  const handlers: ((message: Receive) => void)[] = [];
  const early: Receive[] = [];
  dc.onMessage.subscribe((data) => {
    let message: unknown;
    try {
      message = JSON.parse(data.toString());
    } catch {
      // passed on as undefined, to be rejected as invalid
    }
    if (handlers.length === 0) {
      early.push(message as Receive);
    } else {
      handlers.forEach((h) => h(message as Receive));
    }
  });
  return {
    send: (message) => {
      if (dc.readyState === "open") {
        dc.send(JSON.stringify(message));
      }
    },
    onMessage: (handler) => {
      handlers.push(handler);
      early.splice(0).forEach((m) => handler(m));
    },
    onClose: (handler) => closeHandlers.push(handler),
    close: () => {
      dc.close();
      pc.close();
      onClosed();
    },
  };
}

export type Invite = {
  /** For the joining player to paste */
  code: string;
  /** Connects using the code the player sent back */
  accept: <Send extends Message, Receive>(
    reply: string,
  ) => Promise<Channel<Send, Receive>>;
  cancel: () => void;
};

/** The host's side: an invite for one player */
export async function createInvite(ice: IceOpts): Promise<Invite> {
  const pc = peerConnection(ice);
  const dc = pc.createDataChannel("motli", { ordered: true });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  return {
    code: localCode(pc),
    accept: async <Send extends Message, Receive>(reply: string) => {
      // throws before touching the connection, so a bad paste can be retried
      const answer = decodeCode(reply, "answer");
      await pc.setRemoteDescription(answer);
      return dataChannel<Send, Receive>(
        pc,
        await opened(pc, Promise.resolve(dc)),
      );
    },
    cancel: () => pc.close(),
  };
}

/** The joining player's side: a reply code for the host, and the channel once they paste it */
export async function acceptInvite<Send extends Message, Receive>(
  inviteCode: string,
  ice: IceOpts,
): Promise<{ reply: string; channel: Promise<Channel<Send, Receive>> }> {
  const offer = decodeCode(inviteCode, "offer");
  const pc = peerConnection(ice);
  const dc = new Promise<RTCDataChannel>((resolve) =>
    pc.onDataChannel.subscribe(resolve),
  );
  await pc.setRemoteDescription(offer);
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  return {
    reply: localCode(pc),
    channel: opened(pc, dc, true).then((open) =>
      dataChannel<Send, Receive>(pc, open),
    ),
  };
}
