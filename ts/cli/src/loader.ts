import { Dictionary } from "@motli/core";
import { ConciseDictionary } from "@motli/core/src/Dictionary";
import { TileSet } from "@motli/core/src/TileSet";
import { readFile } from "fs/promises";

export async function loadDictionaryFromFile(
  filePath: string,
): Promise<Dictionary> {
  const contents = await readFile(filePath, { encoding: "utf8" });
  return new ConciseDictionary(JSON.parse(contents));
}

export async function loadTilesFromFile(
  name: string,
  filePath: string,
): Promise<TileSet> {
  const contents = await readFile(filePath, { encoding: "utf8" });
  return TileSet.fromCorpusTileSet(name, JSON.parse(contents));
}
