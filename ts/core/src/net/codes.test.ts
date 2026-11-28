import test, { suite, TestContext } from "node:test";
import {
  CodeError,
  decodeCompactCode,
  encodeCompactCode,
  isCode,
  isCompactCode,
} from "./codes";

/** As werift (the terminals) describes its side */
const WERIFT_OFFER = [
  "v=0",
  "o=- 17122768 0 IN IP4 0.0.0.0",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0",
  "a=extmap-allow-mixed",
  "a=msid-semantic:WMS *",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
  "c=IN IP4 0.0.0.0",
  "a=candidate:2694ba9701c47245a9ca1bfe7 1 udp 2116026367 192.168.0.30 53859 typ host generation 0 ufrag f23a",
  "a=candidate:99712dcbb5814d91a0ba391da 1 udp 1679818751 174.169.94.65 53859 typ srflx raddr 192.168.0.30 rport 53859",
  "a=end-of-candidates",
  "a=ice-ufrag:f23a",
  "a=ice-pwd:a0f9db65b9d522018fcecd",
  "a=ice-options:trickle",
  "a=fingerprint:sha-256 3B:84:14:71:FE:31:EE:DC:E4:DC:FF:D4:3B:5D:99:78:74:99:4C:2A:5A:05:AF:8E:8C:22:2C:2A:01:A4:9F:D3",
  "a=setup:actpass",
  "a=mid:0",
  "a=sctp-port:5000",
  "a=max-message-size:65536",
  "",
].join("\r\n");

/** As Chrome describes its side, with its address hidden behind a made-up name */
const CHROME_ANSWER = [
  "v=0",
  "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0",
  "a=extmap-allow-mixed",
  "a=msid-semantic: WMS",
  "m=application 61254 UDP/DTLS/SCTP webrtc-datachannel",
  "c=IN IP4 203.0.113.7",
  "a=candidate:3829154954 1 udp 2113937151 0f3e5d4c-1b2a-4c3d-9e8f-7a6b5c4d3e2f.local 61254 typ host generation 0 network-cost 999",
  "a=candidate:1520296283 1 udp 1677729535 203.0.113.7 61254 typ srflx raddr 0.0.0.0 rport 0 generation 0 network-cost 999",
  "a=candidate:2402093547 1 udp 2122262783 2001:db8::1:0:2 50123 typ host generation 0",
  "a=candidate:4042143302 1 tcp 1518157055 192.168.1.4 9 typ host tcptype active generation 0",
  "a=ice-ufrag:Zp9/",
  "a=ice-pwd:k2+Dq8YyTt0aXnLm4vWcS7eR",
  "a=ice-options:trickle",
  "a=fingerprint:sha-256 A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:01:12:23:34:45:56:67:78:89:9A:AB:BC:CD:DE:EF:F0",
  "a=setup:active",
  "a=mid:0",
  "a=sctp-port:5000",
  "a=max-message-size:262144",
  "",
].join("\r\n");

/** The attributes that matter for connecting, in a comparable form */
function essentials(sdp: string) {
  const lines = sdp.split("\r\n");
  const keep = (name: string) =>
    lines.find((l) => l.startsWith(`a=${name}:`))?.replace(/^a=[^:]+:/, "");
  return {
    ufrag: keep("ice-ufrag"),
    pwd: keep("ice-pwd"),
    fingerprint: keep("fingerprint"),
    setup: keep("setup"),
    mid: keep("mid"),
    sctp: keep("sctp-port"),
    max: keep("max-message-size"),
    candidates: lines
      .filter((l) => l.startsWith("a=candidate:") && / udp /i.test(l))
      .map((l) => {
        const [, , , , address, port, , type] = l.split(" ");
        return `${type} ${address} ${port}`;
      }),
  };
}

suite("compact codes", () => {
  test("keep everything a connection needs, in about 120 characters", (t: TestContext) => {
    for (const description of [
      { type: "offer" as const, sdp: WERIFT_OFFER },
      { type: "answer" as const, sdp: CHROME_ANSWER },
    ]) {
      const code = encodeCompactCode(description);
      t.assert.ok(code && isCode(code) && isCompactCode(code));
      t.assert.ok(code!.length < 160, `${code!.length} characters`);
      const back = decodeCompactCode(code!, description.type);
      t.assert.strictEqual(back.type, description.type);
      const expected = essentials(description.sdp);
      // IPv6 comes back written out in full, which is the same address
      expected.candidates = expected.candidates.map((c) =>
        c.replace("2001:db8::1:0:2", "2001:db8:0:0:0:1:0:2"),
      );
      t.assert.deepStrictEqual(essentials(back.sdp), expected);
      // and reads the same again
      t.assert.strictEqual(encodeCompactCode(back), code);
    }
  });

  test("survive being pasted with spaces and line breaks", (t: TestContext) => {
    const code = encodeCompactCode({ type: "offer", sdp: WERIFT_OFFER })!;
    const pasted = `  ${code.substring(0, 40)}\n${code.substring(40)} `;
    t.assert.deepStrictEqual(
      essentials(decodeCompactCode(pasted, "offer").sdp),
      essentials(decodeCompactCode(code, "offer").sdp),
    );
  });

  test("explain what's wrong with a bad paste", (t: TestContext) => {
    const offer = encodeCompactCode({ type: "offer", sdp: WERIFT_OFFER })!;
    t.assert.throws(() => decodeCompactCode("hello", "offer"), CodeError);
    t.assert.throws(
      () => decodeCompactCode(offer.substring(0, offer.length - 6), "offer"),
      /damaged/,
    );
    t.assert.throws(
      () => decodeCompactCode(offer + "AAAA", "offer"),
      /damaged/,
    );
    t.assert.throws(
      () => decodeCompactCode(offer, "answer"),
      /That's an invite code/,
    );
  });

  test("leave descriptions they can't keep to the legacy codes", (t: TestContext) => {
    const sha1 = WERIFT_OFFER.replace(
      /a=fingerprint:sha-256 \S+/,
      "a=fingerprint:sha-1 3B:84:14:71:FE:31:EE:DC:E4:DC:FF:D4:3B:5D:99:78:74:99:4C:2A",
    );
    t.assert.strictEqual(
      encodeCompactCode({ type: "offer", sdp: sha1 }),
      undefined,
    );
    const video = WERIFT_OFFER.replace(
      "m=application",
      "m=video 9 UDP/TLS/RTP/SAVPF 96\r\nm=application",
    );
    t.assert.strictEqual(
      encodeCompactCode({ type: "offer", sdp: video }),
      undefined,
    );
  });
});
