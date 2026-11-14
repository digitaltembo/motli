import type { Label } from "@motli/core";

/** English text for labels produced by motli rules. `{name}` is replaced with label opts */
const EN: Record<string, string> = {
  "invalid.gameOver": "The game is over.",
  "invalid.notYourTurn": "It's {name}'s turn.",
  "invalid.disconnected": "Disconnected from the game.",
  "message.boggleSummary": "{name}: {words} ({points} points)",
  "message.boggleShared":
    "Found by more than one player, so they don't count: {words}.",
  "message.dumped": "{name} dumped a tile.",
  "message.peeledAll":
    "{name} peeled! Everyone draws a tile ({left} left in the bunch).",
  "message.bananasWinner":
    "Bananas! {name} wins, using all {tiles} tiles in {time}.",
  "message.playerLeft": "{name} left the game, so it's over.",
  "invalid.invalidTileSet": "Something went wrong: missing tile set.",
  "invalid.invalidString": "Can't make '{string}' from the available tiles.",
  "invalid.tooManyTiles": "Too many letters.",
  "invalid.playAreaIsNotRealWord": "Not a word.",
  "invalid.playAreaHasDuplicateWord": "Already played '{duplicateWord}'.",
  "invalid.wrongLength": "Guesses must be {length} letters.",
  "invalid.placementFormat":
    "Place words as '<word> [position]', e.g. 'hello', 'hello 8h' (across) or 'hello h8' (down).",
  "invalid.noValidPlacement": "There's nowhere '{word}' can be played.",
  "invalid.offBoard": "That word runs off the board.",
  "invalid.conflictingTile":
    "'{letter}' doesn't match the '{existing}' already at {position}.",
  "invalid.notInHand": "You don't have a '{letter}'.",
  "invalid.noTilesPlaced":
    "That word is already on the board; place at least one tile.",
  "invalid.noWordFormed": "No word was formed.",
  "invalid.notWords": "Not words: {words}.",
  "invalid.mustCoverStart": "The first word must cover the center square.",
  "invalid.notConnected": "Words must connect to tiles already on the board.",
  "invalid.gridNotConnected": "All of the tiles in the grid must be connected.",
  "invalid.tilesRemaining": "You still have {count} tiles in your hand.",
  "invalid.swapFormat": "Swap tiles with '/swap <letters>', e.g. '/swap qxz'.",
  "invalid.bagTooSmall": "Not enough tiles left in the bag.",
  "invalid.liftFormat":
    "Lift tiles with '/lift <position> [count]', e.g. '/lift 8h 3' (across) or '/lift h8 3' (down).",
  "invalid.nothingToLift": "There are no tiles there.",
  "invalid.dumpFormat": "Dump a tile with '/dump <letter>'.",
  "invalid.bagEmpty": "There are no tiles left to flip. Type /end to finish.",
  "invalid.tooShort": "Words must be at least {length} letters.",
  "invalid.noSuchWord": "You don't have the word '{word}'.",
  "invalid.mustRearrange":
    "Growing a word has to rearrange it, not just add letters to the end or beginning.",
  "invalid.notOnBoard":
    "Can't trace '{word}' through adjacent tiles on the board.",
  "invalid.soloPass": "There's no one to pass to in a solo game.",
  "invalid.autoFlip":
    "Tiles are flipped automatically at the start of each turn.",
  "invalid.missingLetter": "Words must use the center letter '{letter}'.",
  "invalid.selectionFormat":
    "Mark a word with the cells of its first and last letters, e.g. '3c 3h'.",
  "invalid.notStraight":
    "Words run in straight lines: across, down, or diagonally.",
  "invalid.notHiddenWord": "'{letters}' isn't one of the hidden words.",
  "invalid.alreadyFound": "You already found '{word}'.",
  "invalid.cannotForm": "Can't make '{word}' from the pool or your words.",

  "message.played": "Played {words} for {points} points.",
  "message.playedBingo": "Bingo! Played {words} for {points} points.",
  "message.swapped": "Swapped {count} tiles.",
  "message.gameOver": "Game over! Final score: {score}.",
  "message.wordleWon": "You got it in {guesses}/{max}!",
  "message.wordleLost": "Out of guesses. The word was '{answer}'.",
  "message.drew": "Drew {letters}.",
  "message.peeled": "Peel! Drew {letters}.",
  "message.bananas": "Bananas! Used all {tiles} tiles in {time}.",
  "message.grew": "Grew '{from}' into '{to}'.",
  "message.found": "{word}: +{points}",
  "message.foundWords": "{count} words: {words}",
  "message.timeLeft": "{time} left",
  "message.timeUp": "Time's up!",
  "message.boggleOver": "Game over! Found {count} words for {score} points.",
  "message.turn": "{name}'s turn.",
  "message.handOver": "Pass to {name}, then press enter to see your tiles.",
  "message.passed": "{name} passed.",
  "message.allPassed":
    "Everyone is stuck; remaining tiles count against each player.",
  "message.stole": "{name} stole '{from}' from {victim} to make '{to}'!",
  "message.standings": "Game over! {scores}. {winner} wins!",
  "message.standingsTie": "Game over! {scores}. Tie between {winner}!",
  "message.placedAt": "Placed {word} at {position}.",
  "message.choosePlacement":
    "'{word}' fits in {count} places; type a number to choose:",
  "message.choosePlacementMore":
    "'{word}' fits in {count} places; type a number to choose one of the best {shown}, or give a position:",
  "choice.placement": "{position} ({direction}): {words}",
  "choice.placementScored": "{position} ({direction}): {words} for {points}",
  "message.beePangram": "{word}: +{points}, uses every letter!",
  "message.beeRank": "Rank: {rank} ({score} of {max} points)",
  "message.beeAllFound": "You found every word!",
  "message.beeHint": "{count} words left, by first two letters: {hints}",
  "message.beeMissed": "Missed {count}: {words}",
  "message.foundHidden": "Found {word}! ({count}/{total})",
  "message.foundAllHidden": "Found them all in {time}!",
  "message.wordSearchHint": "The highlighted letter starts '{word}'.",
  "message.wordSearchOver":
    "Found {count} of {total}. The rest are highlighted.",
  "message.emptyGrid": "(empty)",
  "message.typeExit": "Type /exit to quit.",
};

const HELP: Record<string, string> = {
  boggle: `Type words (3+ letters) traced through adjacent tiles, diagonals included, using each tile once.
Points by length: 3-4: 1, 5: 2, 6: 3, 7: 5, 8+: 11.
  /words   list the words you've found
  /end     finish early (for everyone, in multiplayer)
Multiplayer (--host/--join): everyone plays the same board at once; words found by more than one player score nothing.`,
  wordle: `Type a guess. Green: right letter, right spot. Yellow: in the word, wrong spot. Gray: not in the word.`,
  scrabble: `Place a word with '<word> [position]', spelling out the full word including letters already on the board.
  'hello'      play it wherever it fits (if it fits in several places, pick from a numbered list)
  'hello 8h'   across, starting at row 8 column h
  'hello h8'   down, starting at column h row 8
The first word must cover the center square.
  /swap <letters>   exchange tiles with the bag (ends your turn)
  /pass             skip your turn (multiplayer)
  /shuffle          shuffle your rack
  /end              finish the game (remaining rack tiles are subtracted)
With --players, players take turns; the game also ends when every player goes two turns in a row without scoring.`,
  bananagrams: `Use every tile in your hand to build one connected grid of words.
Place with '<word> [position]', including letters already in the grid.
  'word'       first word goes in the center; later ones wherever they connect and make real words
               (if there are several places, pick from a numbered list)
  'word 13m'   across from row 13 column m
  'word m13'   down from column m row 13
  Every play must leave the whole grid connected and made of real words.
  /lift <position> [count]   return tiles from the grid to your hand (the next play must mend any gap)
  /dump <letter>             trade one tile for 3 from the bunch
  /peel                      when your hand is empty and the grid is valid, draw a tile (empty bunch: you win)
  /shuffle                   shuffle your hand
Multiplayer (--host/--join): everyone builds their own grid at once. A peel makes everyone draw a tile;
the first to peel when the bunch has fewer tiles than players wins.`,
  "spelling-bee": `Make words of 4+ letters from the hive, always using the center (first) letter. Letters can be reused.
4-letter words score 1, longer words score their length, and words using every letter earn a bonus.
  /shuffle   shuffle the outer letters
  /words     list the words you've found, and your rank
  /hint      count the words left by their first two letters
  /end       give up and see what you missed`,
  "word-search": `Find the listed words hidden in the grid: across, down, diagonal, or backwards.
Mark one by typing the cells of its first and last letters, e.g. '3c 3h' (row 3, columns c to h).
  /hint   highlight the first letter of a word you haven't found
  /end    give up and reveal the rest`,
  "nd-scrabble": `Scrabble on a board of 3 or more dimensions. Words run along any axis (x, y, z, w, ...), and
every word formed along any axis must be real. The board is shown as 2d slices of x across and y down.
Place a word with '<word> [position]':
  'hello'          play it wherever it fits (if it fits in several places, pick from a numbered list)
  'hello 4,4,4x'   starting at x=4, y=4, z=4, running along x
The first word must cover the center.
  /swap <letters>   exchange tiles with the bag (ends your turn)
  /pass             skip your turn (multiplayer)
  /shuffle          shuffle your rack
  /end              finish the game (remaining rack tiles are subtracted)`,
  anagrams: `Press enter (or /flip) to flip a tile into the pool.
Type a word (4+ letters) to make it from pool tiles, or to grow one of your words by
rearranging it with at least one pool tile (adding letters to the ends doesn't count).
Type '<new> <old>' to grow a specific word. Score is the number of tiles in your words.
  /end   finish the game
With --players, a tile is flipped at the start of each turn. Claim one word (stealing from
anyone, by rearranging their word with pool tiles) or pass with an empty line or /pass.
The game ends when the tiles run out and everyone passes.`,
};

export function t(label: Label): string {
  const key = typeof label === "string" ? label : label.key;
  const opts = typeof label === "string" ? {} : (label.opts ?? {});
  const template = EN[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => opts[name] ?? match);
}

export function help(game?: string) {
  const common = `Commands: /help, /exit`;
  return [game ? HELP[game] : undefined, common].filter(Boolean).join("\n");
}
