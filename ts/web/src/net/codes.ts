import {
  CODE_PREFIX,
  CodeError,
  decodeCompactCode,
  Description,
  encodeCompactCode,
  isCompactCode,
  LEGACY_CODE_PREFIX,
  t,
  tidyCode,
} from "@motli/core";

/**
 * Invite and reply codes: core's compact codes (see core's net/codes), which the cli and tui
 * make too, so browsers and terminals can play together. Codes from before (the whole
 * session description, deflated and base64url encoded) are still read, and made for a
 * description a compact code can't keep
 */

export { CodeError };
export type { Description };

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

/** Packs a session description into a code that's easy to copy, paste, or scan */
export async function encodeCode(description: Description): Promise<string> {
  const compact = encodeCompactCode(description);
  if (compact) {
    return compact;
  }
  const json = JSON.stringify({ t: description.type, s: description.sdp });
  const packed = await pipe(
    new TextEncoder().encode(json),
    new CompressionStream("deflate-raw"),
  );
  return LEGACY_CODE_PREFIX + toBase64Url(packed);
}

/** Unpacks a code made by `encodeCode` (or a terminal), checking it's the kind expected */
export async function decodeCode(
  code: string,
  type: Description["type"],
): Promise<Description> {
  if (isCompactCode(code)) {
    return decodeCompactCode(code, type);
  }
  const trimmed = tidyCode(code);
  if (!trimmed.startsWith(LEGACY_CODE_PREFIX)) {
    throw new CodeError(
      t({ key: "net.notACode", opts: { prefix: CODE_PREFIX } }),
    );
  }
  let parsed: { t?: unknown; s?: unknown };
  try {
    const bytes = await pipe(
      fromBase64Url(trimmed.substring(LEGACY_CODE_PREFIX.length)),
      new DecompressionStream("deflate-raw"),
    );
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new CodeError(t("net.damagedCode"));
  }
  if (parsed.t !== type || typeof parsed.s !== "string") {
    throw new CodeError(
      t(type === "offer" ? "net.wantedInvite" : "net.wantedReply"),
    );
  }
  return { type, sdp: parsed.s };
}
