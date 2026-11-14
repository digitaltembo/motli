import type { Channel, Message } from "@motli/core";
import { decodeCode, encodeCode } from "./codes";

/**
 * WebRTC data channels as motli channels, the browser's side of what the cli does with
 * werift. The host runs the relay and opens one connection per player; connection details
 * are swapped as copy-and-paste codes, so there's no game server, only STUN (to learn your
 * public address) and, on networks that block direct connections, TURN (to relay traffic)
 */

export const DEFAULT_STUN = "stun:stun.l.google.com:19302";

export type IceOpts = {
  /** STUN server URLs */
  stun: string[];
  /** TURN server, for networks where peers can't reach each other directly */
  turn?: { urls: string; username?: string; credential?: string };
};

export const DEFAULT_ICE: IceOpts = { stun: [DEFAULT_STUN] };

/** Longest to wait for gathering addresses (e.g. when a STUN server can't be reached) */
const GATHER_TIMEOUT = 5000;
/**
 * Longest to wait for a connection once both codes have been swapped. Connecting to a
 * terminal can take most of half a minute: it can't use the private addresses browsers
 * give out (made-up .local names), so it tries others first
 */
const CONNECT_TIMEOUT = 60000;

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
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

function localCode(pc: RTCPeerConnection): Promise<string> {
  const description = pc.localDescription;
  if (description == null) {
    throw new Error("No local description");
  }
  return encodeCode({
    type: description.type as "offer" | "answer",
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
          "Couldn't connect. If you're on different networks, one of you may need a TURN server",
        ),
      );
    }, CONNECT_TIMEOUT);
    // Chrome can report a connection "failed" and then connect after all (e.g. while the
    // other side is still checking addresses, as terminals do for a while), so only the
    // time limit decides it failed
    dc.then((channel) => {
      const ready = () => {
        clearTimeout(timer);
        resolve(channel);
      };
      if (channel.readyState === "open") {
        ready();
      } else {
        channel.addEventListener("open", ready, { once: true });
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
  dc.addEventListener("close", onClosed);
  pc.addEventListener("connectionstatechange", () => {
    if (["closed", "failed"].includes(pc.connectionState)) {
      onClosed();
    }
  });
  // hold messages that arrive before anyone listens (e.g. a player's join)
  const handlers: ((message: Receive) => void)[] = [];
  const early: Receive[] = [];
  dc.addEventListener("message", (e: MessageEvent) => {
    let message: unknown;
    try {
      message = JSON.parse(
        typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data),
      );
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
  // binary messages arrive as ArrayBuffers rather than Blobs, so they can be read at once
  dc.binaryType = "arraybuffer";
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  return {
    code: await localCode(pc),
    accept: async <Send extends Message, Receive>(reply: string) => {
      // throws before touching the connection, so a bad paste can be retried
      const answer = await decodeCode(reply, "answer");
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
): Promise<{
  reply: string;
  channel: Promise<Channel<Send, Receive>>;
  cancel: () => void;
}> {
  const offer = await decodeCode(inviteCode, "offer");
  const pc = peerConnection(ice);
  const dc = new Promise<RTCDataChannel>((resolve) =>
    pc.addEventListener("datachannel", (e) => {
      e.channel.binaryType = "arraybuffer";
      resolve(e.channel);
    }),
  );
  await pc.setRemoteDescription(offer);
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  return {
    reply: await localCode(pc),
    channel: opened(pc, dc, true).then((open) =>
      dataChannel<Send, Receive>(pc, open),
    ),
    cancel: () => pc.close(),
  };
}
