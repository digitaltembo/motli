# Games

Every game is a YAML file here, one per game, and each file defines its game completely: nothing is inherited from another file, so a game reads top to bottom. A game is laid out the way it's played: what's on the table, who plays when, what a turn consists of, and how the game ends. Each of those parts lists **components**, small parameterized pieces of rules written in TypeScript (`src/games/components`). The same components are shared between games, so a new game can usually be written in YAML alone, often by copying a game and changing a few lines. [COMPONENTS.md](COMPONENTS.md) lists every component and its parameters.

After adding or changing a file here, run `npm run games -w @motli/core`, which bundles the games into `src/games/builtin.ts` (so browsers get them too), and regenerates COMPONENTS.md and [game.schema.json](game.schema.json). A test fails if any of them is out of date.

## Checking files as you write them

[game.schema.json](game.schema.json) is a JSON Schema for game files, generated from the components, so it always matches them: every part, component and parameter, with its documentation, type and default. Each game file starts with a line pointing at it:

```yaml
# yaml-language-server: $schema=./game.schema.json
```

Editors that use the YAML language server (VS Code's YAML extension, and others) then check the file as you type, and complete component and parameter names with their docs. For a game file elsewhere, point at the schema with its path. The schema checks a file's shape; reading the game (or running the tests) also checks what it can't, like whether the components work together and every option is used. A test checks every built-in game against the schema.

Games don't have to live here to be played: `npm run cli -- -g path/to/my-game.yaml` (or `npm run tui -- ...`) plays one from any file. When hosting it online, the definition is sent to the other players, so they don't need the file. The web surface has a game editor too, which checks against the schema as you type, shows its descriptions as hints, and keeps games in the browser to play or host.

## A game

```yaml
# Crossing words on a board of bonus squares
schema: 1
id: gridwords
name: GridWords
description: Make crossing words on a board of bonus squares, from a rack of seven tiles.

players:
  min: 1
  max: 4

options:
  size:
    label: Size
    description: Cells along each side (odd)
    default: 15
    min: 5
    max: 25
    step: 2

table: # what's set out before play
  board:
    size: $size
    layout: standard
    start: center
  bag:
  rack:
    size: 7

turns: # who plays when
  order: rotate

turn: # what a turn consists of
  play: # playing a word...
    make: # how it's made
      place:
        from: hand
        to: board
    check: # what it must satisfy
      connected:
      real-words:
    score:
      letter-values:
        bingo: { tiles: 7, points: 50 }
    then: # what follows it
      refill:
  instead: # ...or what can be done instead, using up the turn
    swap:
      min-in-bag: 7
    pass:

anytime: # commands that don't use up a turn
  shuffle:
  end:

end: # how the game ends
  out-of-tiles:
  idle-turns:
    rounds: 2
  leftovers:
```

| Part                  |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schema`              | The version of the game file format the game is written in: `1` (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `id`                  | How the game is chosen, e.g. `-g gridwords`; the file's name without `.yaml`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `name`, `description` | What the game is called, and a sentence or two on it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `players`             | The fewest (`min`) and most (`max`) players. `max: 1` is a solo game (the default)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `options`             | Settings players choose when starting a game. Each has a `label`, a `default`, and optionally a `description`, `min`/`max`/`step` for numbers, or `choices`. A default can depend on another option with `default-for`, by that option's value, a range (`3-5`, or `3+` for 3 and up) or a choice: GridWords' `size` has `default-for: { dimensions: { 3+: 5 } }`, for a 5 by 5 by 5 cube rather than 15 by 15 by 15. A parameter set to `$name` takes the option's value. In the CLI they're set with `--set name=value` (`--list` shows each game's); the browser shows a field for each |
| `table`               | The tiles and boards set out before play: bags, boards, racks, dealt grids, puzzles                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `turns`               | Who plays when. `order: rotate` (the default): players take turns, one after another, on one screen or online. `order: together`: everyone plays at once, each at their own screen, online. `start` lists what happens as each turn starts (e.g. AnaGrams flips a tile)                                                                                                                                                                                                                                                                                                                    |
| `turn.play`           | Playing a word, in the order it happens: `make` (exactly one component: how the word is made, e.g. placed on a board, traced through a grid, spelled from letters, guessed), `check` (what it must satisfy; the first check it fails is the error the player sees), `score`, and `then` (what follows, e.g. refilling the rack). Optionally `commit`, for games where plays wait for something else to count (WordRush' /draw)                                                                                                                                                             |
| `turn.instead`        | What a player can do instead of playing, which uses up their turn (swap, pass)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `anytime`             | Commands that don't use up a turn (shuffle, hints, end)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `end`                 | How the game ends, and what happens when it does (e.g. leftover tiles counting against their owner)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `notes`               | Lines added to the instructions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `instructions`        | Instructions replacing the derived ones, for when the derived ones won't do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `daily`               | `true` for games with a daily puzzle: its randomness is seeded by the day and every setting, so it's the same for everyone that day with the same settings                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Under each part, every key names a component, followed by its parameters (written with dashes, like `min-length`), or by nothing to take the defaults. Components are built in the order of the parts above, so later ones build on earlier ones: `letter-values` scores the words `place` placed, with the board's bonus cells, and `refill` fills the rack from the bag. To use a component twice, give it another key and say which it is with `use: <component>`.

Instructions (`/help`, and **How to play** in the browser) are derived from the components and their parameters, in the same layout: what's on the table, how to play and what a play must satisfy, how it ends, what you can do instead of playing, and what you can do any time. The hints surfaces need are derived too, like whether tiles are dragged onto a board or tapped to spell, and whether they show scores.

## The same pieces, in different games

The checks and scoring are shared between games, whatever makes the word. WordSnake and MixWords check words the same way, and differ in how they're made (traced through a grid, or spelled from a set of letters):

```yaml
# wordsnake.yaml
turns:
  order: together

turn:
  play:
    make:
      trace:
        diagonals: true
        reuse: false
    check:
      min-length:
        length: 3
      real-words:
      not-repeated:
    score:
      by-length:
        table: { "3": 1, "4": 1, "5": 2, "6": 3, "7": 5, "8+": 11 }
        shared: cancel
```

```yaml
# mixwords.yaml
turn:
  play:
    make:
      spell:
        from: letters
    check:
      min-length:
        length: 4
      uses-letter:
        letter: required
      real-words:
      not-repeated:
    score:
      by-length:
        table: { "4": 1, "5+": length }
        every-letter-bonus: 7
    then:
      rank:
```

GridWords, WordSnake and WordRush take a `dimensions` option: 3 makes the board a cube, where words run (or are traced) along any axis, and 4 or more go further. `board` and `dealt-grid` take `dimensions` for this, and the rest of the components work in any number of them.

Variants are options, not separate games, when the difference is a parameter or two:

- **Diagonal GridWords** is GridWords with `diagonals: true`, which `place` takes to let words run diagonally too (written `lines: [across, down, diagonal-down, diagonal-up]` in full).
- **Diamond GridWords** is GridWords with `layout: diamond`: an 11 by 11 board with a quadruple word square in each corner. A game can draw a board of its own too, as text (a quarter of the board, mirrored, with `mirror: true`), with bonus squares of its own under `bonuses`.
- **WordSnake, reusing tiles** is WordSnake with `reuse: true`, which `trace` takes to let a word use a tile more than once; the shortest word then defaults to 4 letters (`min-length` has `default-for: { reuse: { true: 4 } }`).

## Errors

Definitions are checked when they're read: unknown parts, components, parameters or options, parameters of the wrong type, components in the wrong part, a play without exactly one way to make it, and options no component uses are all errors, naming the game and where in it, e.g. `my-game: turn.play.make.trace: trace has no parameter "min-lenght" (it takes on, diagonals, reuse)`. Components that only work together (like `connected`, which needs `place`) say so when the game is made.

## Versions of the format

`schema` says which version of this file format a game is written in, and every game needs it. motli reads one version (`GAME_SCHEMA_VERSION` in `src/games/types.ts`, now 1), and explains when a file is written in another: a newer version means motli needs updating to play it. The same goes for games sent by another player online, so a host with a newer motli can't send a game that older players would misread. The JSON Schema is for the same version, and accepts only it.

The version goes up when the format changes in a way that would break existing files (renaming or removing a part, component or parameter, or changing what one means), or when a file using something new would be misread by older code. Adding a component or an optional parameter doesn't need a new version: older code rejects a file using one, naming what it doesn't know. When the version goes up, update every game file here, and note what changed.

## New components

When a game needs something no component does, add one in `src/games/components` with `component({ name, section, doc, params, build })`, and add it to `COMPONENT_LIST` in `src/games/library.ts`. The section is the part of a game it goes in (`table`, `start`, `make`, `check`, `score`, `then`, `commit`, `instead`, `anytime` or `end`); the same name can mean related things in two parts, like `flip` as each turn starts and as a command. `build` gets the parameters (with defaults filled in and options substituted) and a `GameBuilder`, which adds tile sets, rules, commands, ways to end, and lines of instructions. A component that makes plays says what words a play formed (`setPlayedWords`), so the shared checks and scoring work with it, and how a computer finds plays (`computerPlays`, below). Its `doc`s become COMPONENTS.md. Keep components small and general: a check or a score that another game could use is better than one built into a single game.

## Computer players

Every game can be played by the computer (`computerMove` in [src/computer](../src/computer)), which plays the way a person does: it types a line of input, like `cat 8h` or `/swap qz`, so it plays on any surface, and online. Each make component says how to find plays in its game (`g.computerPlays`): `place` searches the board for every word the rack can make that crosses the tiles already played, scored with the board's bonus cells; `trace` follows a trie of the dictionary through the grid; `spell` and `anagram` spell from the letters available; `guess` keeps to the words the marks so far allow, guessing the ones that split them into the most groups; `mark-line` reads the grid for the listed words. Components can refine how plays are chosen: `draw` searches a few plays ahead (best first, by tiles left in the hand) for plays that use up the whole hand. Components for when nothing can be played say what to do instead (`g.computerOtherwise`): `swap` trades the rack (or, in an `anytime` section, gives back the hardest letter), `pass` passes.

In online games, the host seats computers in its relay (`ComputerPeer`), where they join and play like anyone else, at a difficulty: `easy`, `medium` or `hard` (`DIFFICULTIES`: how well they choose, and how quickly they play). Every surface shows them like any other player; the terminals seat them with `--computers`, and the browser from the host's lobby.

A finder only needs to find plausible plays. Each is tried on a copy of the game with all of its rules, and the best that's allowed is chosen (by the value the finder gives it, like a placement's score, or otherwise the points it earns), so checks a finder doesn't know about, like `min-length` or `uses-letter`, are still kept. A game made of these components gets a computer player without any more code.
