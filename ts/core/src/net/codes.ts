import { t } from "../text";

/**
 * Invite and reply codes, for connecting over WebRTC without a server: each is one side's
 * session description, which the other side needs before they can connect.
 *
 * A session description is mostly boilerplate. Everything a motli connection (one data
 * channel) needs from it is its ICE credentials, its DTLS certificate's fingerprint, its DTLS
 * role, its SCTP settings and its addresses, so a code carries just those, packed into bytes,
 * and the description is written out again from them. That makes codes about 120 characters
 * instead of 600 or more: short enough to paste in one message, and for a QR code a phone
 * reads at a glance. Browsers (the web surface) and werift (the terminals) both read them.
 *
 * Codes from before (`motli:`, the whole description deflated) are still read by the
 * surfaces, which have the compression this module, shared by both, does without
 */

export type Description = { type: "offer" | "answer"; sdp: string };

/** Codes as they're made now */
export const CODE_PREFIX = "motli1:";
/** Codes from before: the whole description, deflated */
export const LEGACY_CODE_PREFIX = "motli:";

/** A code that isn't the one wanted, or isn't one at all (rather than a failed connection) */
export class CodeError extends Error {}

/** Whether text is an invite or reply code, of either kind */
export function isCode(text: string) {
  const trimmed = text.trim();
  return (
    trimmed.startsWith(CODE_PREFIX) || trimmed.startsWith(LEGACY_CODE_PREFIX)
  );
}

/** Whether a code is one made now (rather than a legacy one) */
export function isCompactCode(text: string) {
  return tidyCode(text).startsWith(CODE_PREFIX);
}

/** A code as pasted, without the spaces and line breaks it may have picked up */
export function tidyCode(text: string) {
  return text.trim().replace(/\s+/g, "");
}

const VERSION = 1;
const SETUPS = ["actpass", "active", "passive"] as const;
const CANDIDATE_TYPES = ["host", "srflx", "prflx", "relay"] as const;
/** ICE credentials are drawn from exactly these 64 characters (RFC 8839's ice-char) */
const ICE_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64URL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const DEFAULT_SCTP_PORT = 5000;

/** What's kept of a session description */
type Essentials = {
  type: Description["type"];
  setup: (typeof SETUPS)[number];
  ufrag: string;
  pwd: string;
  /** sha-256, as bytes */
  fingerprint: Uint8Array;
  mid: string;
  sctpPort: number;
  /** 0 when the description doesn't say */
  maxMessageSize: number;
  candidates: Candidate[];
};

type Candidate = {
  type: (typeof CANDIDATE_TYPES)[number];
  address: string;
  port: number;
};

/** Reads what a code keeps from a description, or undefined if it has anything else */
function essentials(description: Description): Essentials | undefined {
  const lines = description.sdp.split(/\r?\n/).map((l) => l.trim());
  const attr = (name: string) =>
    lines.find((l) => l.startsWith(`a=${name}:`))?.substring(name.length + 3);
  const media = lines.filter((l) => l.startsWith("m="));
  // one section, for the data channel: anything else wouldn't survive being written out again
  if (media.length !== 1 || !/^m=application \d+ .*SCTP/.test(media[0])) {
    return undefined;
  }
  const ufrag = attr("ice-ufrag");
  const pwd = attr("ice-pwd");
  const setup = attr("setup") as Essentials["setup"] | undefined;
  const [algorithm, hex] = (attr("fingerprint") ?? "").split(" ");
  const mid = attr("mid") ?? "0";
  if (
    !ufrag ||
    !pwd ||
    !isIceString(ufrag) ||
    !isIceString(pwd) ||
    !setup ||
    !SETUPS.includes(setup) ||
    algorithm?.toLowerCase() !== "sha-256" ||
    !/^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/.test(hex ?? "") ||
    new TextEncoder().encode(mid).length > 255
  ) {
    return undefined;
  }
  const candidates: Candidate[] = [];
  for (const line of lines) {
    if (!line.startsWith("a=candidate:")) {
      continue;
    }
    // foundation component protocol priority address port typ type ...
    const parts = line.substring("a=candidate:".length).split(/\s+/);
    const [, component, protocol, , address, port, typ, type] = parts;
    // TCP candidates are rarely what connects, so they're left out to keep codes short
    if (
      component !== "1" ||
      protocol?.toLowerCase() !== "udp" ||
      typ !== "typ" ||
      !CANDIDATE_TYPES.includes(type as Candidate["type"]) ||
      !address ||
      !(Number(port) > 0 && Number(port) < 65536)
    ) {
      continue;
    }
    if (packAddress(address) == null) {
      continue;
    }
    candidates.push({
      type: type as Candidate["type"],
      address,
      port: Number(port),
    });
  }
  if (candidates.length > 255) {
    return undefined;
  }
  return {
    type: description.type,
    setup,
    ufrag,
    pwd,
    fingerprint: Uint8Array.from(
      hex.split(":").map((byte) => parseInt(byte, 16)),
    ),
    mid,
    sctpPort: Number(attr("sctp-port") ?? DEFAULT_SCTP_PORT),
    maxMessageSize: Number(attr("max-message-size") ?? 0),
    candidates,
  };
}

/**
 * Writes a description out again: the same connection, as browsers and werift describe a
 * data channel. Candidates get standard priorities for their type, and made-up foundations
 */
function describe(e: Essentials): Description {
  const fingerprint = Array.from(e.fingerprint, (b) =>
    b.toString(16).toUpperCase().padStart(2, "0"),
  ).join(":");
  const candidates = e.candidates.map((c, i) => {
    const preference = { host: 126, prflx: 110, srflx: 100, relay: 0 }[c.type];
    // RFC 8445's formula, with each candidate a little behind the one before
    const priority = preference * 2 ** 24 + (65535 - i) * 2 ** 8 + 255;
    const related = c.type === "host" ? "" : " raddr 0.0.0.0 rport 0";
    return `a=candidate:${i + 1} 1 udp ${priority} ${c.address} ${c.port} typ ${c.type}${related}`;
  });
  const sdp = [
    "v=0",
    "o=- 1 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    `a=group:BUNDLE ${e.mid}`,
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    ...candidates,
    "a=end-of-candidates",
    `a=ice-ufrag:${e.ufrag}`,
    `a=ice-pwd:${e.pwd}`,
    `a=fingerprint:sha-256 ${fingerprint}`,
    `a=setup:${e.setup}`,
    `a=mid:${e.mid}`,
    `a=sctp-port:${e.sctpPort}`,
    ...(e.maxMessageSize ? [`a=max-message-size:${e.maxMessageSize}`] : []),
    "",
  ].join("\r\n");
  return { type: e.type, sdp };
}

function isIceString(text: string) {
  return (
    text.length > 0 &&
    text.length <= 255 &&
    [...text].every((c) => ICE_CHARS.includes(c))
  );
}

/** Addresses: IPv4, IPv6, or the made-up names (a UUID, then .local) browsers hide theirs behind */
const enum AddressKind {
  V4 = 0,
  V6 = 1,
  Mdns = 2,
}

function packAddress(
  address: string,
): { kind: AddressKind; bytes: number[] } | undefined {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (v4) {
    const bytes = v4.slice(1).map(Number);
    return bytes.every((b) => b < 256)
      ? { kind: AddressKind.V4, bytes }
      : undefined;
  }
  const mdns =
    /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i.exec(
      address,
    );
  if (mdns) {
    return { kind: AddressKind.Mdns, bytes: hexBytes(mdns.slice(1).join("")) };
  }
  if (address.includes(":")) {
    const v6 = parseV6(address);
    return v6 && { kind: AddressKind.V6, bytes: v6 };
  }
  return undefined;
}

function unpackAddress(kind: number, bytes: Uint8Array): string {
  switch (kind) {
    case AddressKind.V4:
      return Array.from(bytes).join(".");
    case AddressKind.V6: {
      const groups = [];
      for (let i = 0; i < 16; i += 2) {
        groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
      }
      return groups.join(":");
    }
    default: {
      const hex = Array.from(bytes, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}.local`;
    }
  }
}

const ADDRESS_LENGTHS = [4, 16, 16];

function hexBytes(hex: string) {
  return Array.from({ length: hex.length / 2 }, (_, i) =>
    parseInt(hex.substring(i * 2, i * 2 + 2), 16),
  );
}

/** An IPv6 address as 16 bytes, or undefined if it isn't one (e.g. it has a zone, %eth0) */
function parseV6(address: string): number[] | undefined {
  if (!/^[0-9a-f:]+$/i.test(address)) {
    return undefined;
  }
  const halves = address.split("::");
  if (halves.length > 2) {
    return undefined;
  }
  const groups = (part: string) => (part ? part.split(":") : []);
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (
    (halves.length === 1 && missing !== 0) ||
    (halves.length === 2 && missing < 1)
  ) {
    return undefined;
  }
  const all = [...head, ...Array(Math.max(0, missing)).fill("0"), ...tail];
  if (all.some((g) => g.length === 0 || g.length > 4)) {
    return undefined;
  }
  return all.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 255];
  });
}

/** Bytes, written and read in order */
class Writer {
  bytes: number[] = [];
  byte(b: number) {
    this.bytes.push(b & 255);
  }
  /** Unsigned, seven bits at a time */
  varint(n: number) {
    while (n >= 128) {
      this.byte(n % 128 | 128);
      n = Math.floor(n / 128);
    }
    this.byte(n);
  }
  raw(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) this.byte(bytes[i]);
  }
  /** An ICE credential: its length, then six bits a character */
  ice(text: string) {
    this.byte(text.length);
    let bits = 0;
    let count = 0;
    for (const c of text) {
      bits = (bits << 6) | ICE_CHARS.indexOf(c);
      count += 6;
      while (count >= 8) {
        count -= 8;
        this.byte(bits >> count);
      }
      bits &= (1 << count) - 1;
    }
    if (count > 0) {
      this.byte(bits << (8 - count));
    }
  }
}

class Reader {
  at = 0;
  constructor(private bytes: Uint8Array) {}
  byte() {
    if (this.at >= this.bytes.length) {
      throw new CodeError(t("net.damagedCode"));
    }
    return this.bytes[this.at++];
  }
  varint() {
    let n = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = this.byte();
      n += (b & 127) * scale;
      if (b < 128) {
        return n;
      }
      if (scale > 2 ** 28) {
        throw new CodeError(t("net.damagedCode"));
      }
    }
  }
  raw(length: number) {
    return Uint8Array.from({ length }, () => this.byte());
  }
  ice() {
    const length = this.byte();
    const raw = this.raw(Math.ceil((length * 6) / 8));
    let text = "";
    let bits = 0;
    let count = 0;
    let i = 0;
    while (text.length < length) {
      if (count < 6) {
        bits = (bits << 8) | raw[i++];
        count += 8;
      }
      count -= 6;
      text += ICE_CHARS[(bits >> count) & 63];
      bits &= (1 << count) - 1;
    }
    return text;
  }
  get done() {
    return this.at === this.bytes.length;
  }
}

function pack(e: Essentials): Uint8Array {
  const w = new Writer();
  // the version, whether it's an answer, and the DTLS role
  w.byte(
    (VERSION << 4) |
      ((e.type === "answer" ? 1 : 0) << 2) |
      SETUPS.indexOf(e.setup),
  );
  w.ice(e.ufrag);
  w.ice(e.pwd);
  w.raw(e.fingerprint);
  const mid = new TextEncoder().encode(e.mid);
  w.byte(mid.length);
  w.raw(mid);
  w.varint(e.sctpPort);
  w.varint(e.maxMessageSize);
  w.byte(e.candidates.length);
  for (const c of e.candidates) {
    const address = packAddress(c.address)!;
    w.byte((CANDIDATE_TYPES.indexOf(c.type) << 2) | address.kind);
    w.raw(address.bytes);
    w.byte(c.port >> 8);
    w.byte(c.port);
  }
  return Uint8Array.from(w.bytes);
}

function unpack(bytes: Uint8Array): Essentials {
  const damaged = () => new CodeError(t("net.damagedCode"));
  const r = new Reader(bytes);
  const head = r.byte();
  if (head >> 4 !== VERSION || (head & 3) >= SETUPS.length) {
    throw damaged();
  }
  const ufrag = r.ice();
  const pwd = r.ice();
  const fingerprint = r.raw(32);
  const mid = new TextDecoder().decode(r.raw(r.byte()));
  const sctpPort = r.varint();
  const maxMessageSize = r.varint();
  const candidates: Candidate[] = [];
  for (let n = r.byte(); n > 0; n--) {
    const flags = r.byte();
    const kind = flags & 3;
    const type = CANDIDATE_TYPES[flags >> 2];
    if (kind >= ADDRESS_LENGTHS.length || type == null) {
      throw damaged();
    }
    const address = unpackAddress(kind, r.raw(ADDRESS_LENGTHS[kind]));
    const port = (r.byte() << 8) | r.byte();
    candidates.push({ type, address, port });
  }
  if (!r.done) {
    throw damaged();
  }
  return {
    type: (head >> 2) & 1 ? "answer" : "offer",
    setup: SETUPS[head & 3],
    ufrag,
    pwd,
    fingerprint,
    mid,
    sctpPort,
    maxMessageSize,
    candidates,
  };
}

function toBase64Url(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n =
      (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let c = 0; c < chars; c++) {
      out += BASE64URL[(n >> (18 - c * 6)) & 63];
    }
  }
  return out;
}

function fromBase64Url(text: string) {
  const out: number[] = [];
  let bits = 0;
  let count = 0;
  for (const c of text) {
    const v = BASE64URL.indexOf(c);
    if (v < 0) {
      throw new CodeError(t("net.damagedCode"));
    }
    bits = (bits << 6) | v;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out.push((bits >> count) & 255);
      bits &= (1 << count) - 1;
    }
  }
  return Uint8Array.from(out);
}

/**
 * The code for a description, or undefined if it has something a code can't keep (e.g.
 * media besides the data channel, or a fingerprint other than sha-256), for the surface to
 * make a legacy code instead
 */
export function encodeCompactCode(
  description: Description,
): string | undefined {
  const e = essentials(description);
  return e && CODE_PREFIX + toBase64Url(pack(e));
}

/** Reads a code made by encodeCompactCode, checking it's the kind expected */
export function decodeCompactCode(
  code: string,
  type: Description["type"],
): Description {
  const tidy = tidyCode(code);
  if (!tidy.startsWith(CODE_PREFIX)) {
    throw new CodeError(
      t({ key: "net.notACode", opts: { prefix: CODE_PREFIX } }),
    );
  }
  const e = unpack(fromBase64Url(tidy.substring(CODE_PREFIX.length)));
  if (e.type !== type) {
    throw new CodeError(
      t(type === "offer" ? "net.wantedInvite" : "net.wantedReply"),
    );
  }
  return describe(e);
}
