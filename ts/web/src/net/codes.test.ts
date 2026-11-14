import test, { suite, TestContext } from "node:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { decodeCode, encodeCode } from "./codes";

const sdp = "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\n";

suite("codes", () => {
  test("are made the same way as the cli's, so browsers and terminals can play together", async (t: TestContext) => {
    const code = await encodeCode({ type: "offer", sdp });
    t.assert.ok(code.startsWith("motli:"));
    // read as the cli reads them
    const json = inflateRawSync(
      Buffer.from(code.substring("motli:".length), "base64url"),
    ).toString("utf8");
    t.assert.deepStrictEqual(JSON.parse(json), { t: "offer", s: sdp });
    // and a code the cli made, read here
    const fromCli =
      "motli:" +
      deflateRawSync(JSON.stringify({ t: "answer", s: sdp })).toString(
        "base64url",
      );
    t.assert.deepStrictEqual(await decodeCode(` ${fromCli}\n`, "answer"), {
      type: "answer",
      sdp,
    });
  });

  test("explain what's wrong with a bad paste", async (t: TestContext) => {
    const offer = await encodeCode({ type: "offer", sdp });
    await t.assert.rejects(decodeCode("hello", "offer"), /isn't a motli code/);
    await t.assert.rejects(decodeCode("motli:AAAA", "offer"), /damaged/);
    await t.assert.rejects(
      decodeCode(offer, "answer"),
      /That's an invite code/,
    );
  });
});
