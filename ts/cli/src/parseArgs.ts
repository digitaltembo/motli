import yargs from "yargs";

export async function parseArgs() {
  return yargs(process.argv.slice(2))
    .env("MOTLI")
    .options({
      game: { choices: ["boggle", "scrabble", "test"], alias: "g" },
      dictionary: {
        type: "string",
        alias: "d",
        demandOption: "Dictionary must be provided to play",
      },
      tiles: {
        type: "string",
        alias: "t",
        demandOption: "TileSet must be provided to play",
      },
    })
    .parse();
}
