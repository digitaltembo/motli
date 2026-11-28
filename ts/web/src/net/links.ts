import { isCode, parseLobbyAddress, tidyCode } from "@motli/core";

/**
 * Links that open this page ready to join a game without a motli server: the host's invite
 * code after a #, e.g. https://example.github.io/motli/#invite=motli1:…, which is what the
 * host's QR codes hold. What's after the # never leaves the browser, so the code isn't sent
 * to whatever serves the page
 */

/** This page's address, without anything after it (so it works wherever the page is served) */
function pageUrl() {
  const loc = globalThis.location;
  if (!loc) {
    return "http://localhost/";
  }
  return loc.origin + loc.pathname.replace(/[^/]*$/, "");
}

/** A link that opens this page, ready to join with the invite code */
export function inviteLink(code: string) {
  // codes are made of characters links can carry as they are (: included, after a #)
  return `${pageUrl()}#invite=${code}`;
}

/**
 * The invite code the page was opened with, if any. Read once, and taken out of the address,
 * so reloading doesn't offer to join again
 */
export const linkedInvite: string | undefined = (() => {
  const loc = globalThis.location;
  const invite = new URLSearchParams(loc?.hash.replace(/^#/, "") ?? "").get(
    "invite",
  );
  if (!invite || !isCode(invite)) {
    return undefined;
  }
  history.replaceState(null, "", loc.href.replace(/#.*$/, ""));
  return tidyCode(invite);
})();

/**
 * What a scanned QR code says to join with: an invite link (the host's QR code), a lobby's
 * link (with its password, if it came with one), or a code itself (a player's reply)
 */
export function readScan(
  text: string,
): { code: string; password?: string } | undefined {
  const trimmed = text.trim();
  if (isCode(trimmed)) {
    return { code: tidyCode(trimmed) };
  }
  let hash = "";
  try {
    hash = new URL(trimmed).hash.replace(/^#/, "");
  } catch {
    // not a link: maybe a lobby's address written without its scheme
  }
  const params = new URLSearchParams(hash);
  const invite = params.get("invite");
  if (invite && isCode(invite)) {
    return { code: tidyCode(invite) };
  }
  const lobby = parseLobbyAddress(trimmed);
  if (lobby) {
    return { code: lobby.code, password: params.get("password") ?? undefined };
  }
  return undefined;
}
