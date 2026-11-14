import test, { suite, TestContext } from "node:test";
import { BasicDictionary, scrabble, Tile, TileSet } from "@motli/core";
import { Matrix4, Ray, Vector3 } from "three";
import { isVolume, pickCell, SPACING, volumeLayout } from "./volume";

const dict = new BasicDictionary([{ word: "cat" }]);
const bag = new TileSet(
  "bag",
  "abcdefg"
    .repeat(20)
    .split("")
    .map((l) => new Tile([l])),
);
const board = (dimensions: number) =>
  scrabble(dict, bag.clone(), { dimensions, size: 5 }).tileSets.find(
    (s) => s.name === "board",
  )!;

suite("volumes", () => {
  test("lays a 3d board out as a cube centered on the origin", (t: TestContext) => {
    const b = board(3);
    t.assert.ok(isVolume(b));
    t.assert.ok(!isVolume(board(2)));
    const { cells, sizes } = volumeLayout(b);
    t.assert.deepStrictEqual(sizes, [5, 5, 5]);
    const center = cells.find((c) => c.coords.every((v) => v === 2))!;
    t.assert.ok(center.position.length() < 1e-9);
    // x across, rows down, layers into the screen
    const step = (coords: number[]) =>
      cells.find((c) => c.coords.join() === coords.join())!.position;
    const near = (a: Vector3, b: number[]) =>
      a.distanceTo(new Vector3(...b)) < 1e-9;
    t.assert.ok(near(step([3, 2, 2]), [SPACING, 0, 0]));
    t.assert.ok(near(step([2, 3, 2]), [0, -SPACING, 0]));
    t.assert.ok(near(step([2, 2, 3]), [0, 0, -SPACING]));
  });

  test("picks the nearest candidate cell along a ray", (t: TestContext) => {
    const { cells } = volumeLayout(board(3));
    // looking straight into the screen through the middle
    const ray = new Ray(new Vector3(0, 0, 20), new Vector3(0, 0, -1));
    const all = pickCell(ray, cells, new Matrix4(), () => true)!;
    t.assert.deepStrictEqual(all.coords, [2, 2, 0]);
    // with the front cell taken, the next one back
    const behind = pickCell(ray, cells, new Matrix4(), (c) => c.coords[2] > 0)!;
    t.assert.deepStrictEqual(behind.coords, [2, 2, 1]);
    // rotated a quarter turn about y, the ray runs along x instead
    const turned = new Matrix4().makeRotationY(Math.PI / 2);
    t.assert.deepStrictEqual(
      pickCell(ray, cells, turned, () => true)!.coords,
      [0, 2, 2],
    );
    // cells next to tiles win over nearer ones in front of them
    const preferred = pickCell(
      ray,
      cells,
      new Matrix4(),
      () => true,
      (c) => c.coords[2] === 3,
    )!;
    t.assert.deepStrictEqual(preferred.coords, [2, 2, 3]);
    // and misses entirely off to the side
    const miss = new Ray(new Vector3(50, 0, 20), new Vector3(0, 0, -1));
    t.assert.strictEqual(
      pickCell(miss, cells, new Matrix4(), () => true),
      undefined,
    );
  });
});
