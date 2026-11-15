import { suite, test, TestContext } from "node:test";
import { fill, MESSAGES, t } from "./text";

suite("text", () => {
  test("fills in values, leaving any not given", (t: TestContext) => {
    t.assert.strictEqual(
      fill("{name} has {count} {what}", { name: "ann", count: 3 }),
      "ann has 3 {what}",
    );
  });

  test("chooses a plural form by count", (t: TestContext) => {
    const text = { one: "{count} tile", other: "{count} tiles" };
    t.assert.strictEqual(fill(text, { count: 1 }), "1 tile");
    t.assert.strictEqual(fill(text, { count: 0 }), "0 tiles");
    t.assert.strictEqual(fill(text, { count: "2" }), "2 tiles");
  });

  test("gives the text for labels, or the key for unknown ones", (c: TestContext) => {
    c.assert.strictEqual(
      t({ key: "invalid.notInHand", opts: { letter: "q" } }),
      "You don't have a 'q'.",
    );
    c.assert.strictEqual(t("no.such.key"), "no.such.key");
    c.assert.ok(Object.values(MESSAGES).every((m) => typeof m === "string"));
  });
});
