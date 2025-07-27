import yargs from "yargs";

export async function parseArgs() {
  return yargs(process.argv.slice(2))
    .options({
      game: { choices: ["boggle"], alias: "g" },
    })
    .parse();
}
