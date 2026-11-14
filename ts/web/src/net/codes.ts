/**
 * Invite and reply codes: a WebRTC session description, deflated and base64url encoded,
 * exactly as the cli and tui make them, so browsers and terminals can play together
 */

export type Description = { type: "offer" | "answer"; sdp: string };

const CODE_PREFIX = "motli:";

async function pipe(bytes: Uint8Array, stream: GenericTransformStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(text: string) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Packs a session description into a code that's easy to copy and paste */
export async function encodeCode(description: Description): Promise<string> {
  const json = JSON.stringify({ t: description.type, s: description.sdp });
  const packed = await pipe(
    new TextEncoder().encode(json),
    new CompressionStream("deflate-raw"),
  );
  return CODE_PREFIX + toBase64Url(packed);
}

/** Unpacks a code made by `encodeCode`, checking it's the kind expected */
export async function decodeCode(
  code: string,
  type: Description["type"],
): Promise<Description> {
  const trimmed = code.trim().replace(/\s+/g, "");
  if (!trimmed.startsWith(CODE_PREFIX)) {
    throw new Error(
      `That isn't a motli code (they start with "${CODE_PREFIX}")`,
    );
  }
  let parsed: { t?: unknown; s?: unknown };
  try {
    const bytes = await pipe(
      fromBase64Url(trimmed.substring(CODE_PREFIX.length)),
      new DecompressionStream("deflate-raw"),
    );
    parsed = JSON.parse(new TextDecoder().decode(bytes));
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
