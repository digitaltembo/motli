import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  wordRush,
  indexAt,
  gridWords,
  Tile,
  TileSet,
} from "@motli/core";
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
  gridWords(dict, bag.clone(), { dimensions, size: 5 }).tileSets.find(
    (s) => s.name === "board",
  )!;

suite("volumes", () => {
  test("a cropped board (wordrush') only shows the cells around its tiles", (t: TestContext) => {
    const grid = wordRush(dict, bag.clone(), {
      dimensions: 3,
      gridSize: 15,
    }).tileSets.find((s) => s.name === "grid")!;
    // empty: the middle, at least 5 cells along each side
    let layout = volumeLayout(grid);
    t.assert.deepStrictEqual(layout.sizes, [5, 5, 5]);
    t.assert.deepStrictEqual(layout.origin, [5, 5, 5]);
    t.assert.strictEqual(layout.cells.length, 125);
    // a word along x, from 3 to 7: 2 cells of margin around it
    for (let x = 3; x <= 7; x++) {
      grid.tiles[indexAt(grid, [x, 7, 7])] = new Tile(["a"]);
    }
    layout = volumeLayout(grid);
    t.assert.deepStrictEqual(layout.origin, [1, 5, 5]);
    t.assert.deepStrictEqual(layout.sizes, [9, 5, 5]);
    t.assert.deepStrictEqual(
      layout.axes[0].labels.map((l) => l.text),
      ["2", "3", "4", "5", "6", "7", "8", "9", "10"],
    );
    // centered, as uncropped cubes are
    const middle = layout.cells.find((c) => c.coords.join() === "5,7,7")!;
    t.assert.ok(middle.position.length() < 1e-9);
  });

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
