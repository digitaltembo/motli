# @motli/web

A browser surface for motli's games, built with React and Vite.

```sh
npm run web            # from the repo root, then open the printed URL
npm run build --workspace ts/web   # a static build in ts/web/dist
```

The dictionaries and tile sets come from `go/corpus/data`. They aren't checked in, so generate them with the corpus tools first. The dev server serves them at `/data/`, and builds copy in only the three files the app loads.

Publishing a GitHub release deploys a build to GitHub Pages ([.github/workflows/pages.yml](../../.github/workflows/pages.yml)), served under the repository's path. Since CI can't generate the corpus data, it takes those three files from the release's assets, or else from a release tagged `corpus-data` that holds them. Pages has no motli server, so online games there swap invites and replies, by QR code or by pasting.

## Playing

Typing works everywhere, just like the cli and tui. Letters and commands go into the bar at the bottom, Enter submits, Backspace deletes, Esc clears (or recalls placed tiles), and ↑/↓ step through earlier inputs. In games with `/shuffle`, the `` ` `` key shuffles. `/help` explains the current game, `/new` starts another, and once a game is over, `/replay` (or Play again) plays it again with the same settings and players, and new tiles. Online, anyone can replay for everyone, as long as no one has left.

Each game can also be played with a pointer:

- **Placing** (gridwords, wordrush): drag tiles from your rack onto the board, or click a tile and then a cell. Placed tiles stay pending until you press Enter or **Play**. They're turned into the same `<word> <position>` command you'd type, including tiles already on the board in that line (diagonal lines too, with GridWords' diagonals setting). Click or drag a pending tile to take it back, or press **Recall**. In wordrush you can also drag played tiles back to your hand (`/lift`) or to another cell.
- **Spelling** (wordguess, wordsnake, mixwords, anagrams): tap tiles to spell, and the word appears as tiles in the bar at the bottom. Click a tile there to take it out, or press Backspace. In games where each tile can only be used once (wordsnake, anagrams), tiles in the word take the theme's highlight color, and tapping one again takes it back out. Typed letters mark tiles too; in wordsnake (and its variants) the marked tiles trace a path of adjacent tiles through the whole word. In wordsnake you can also press a tile and drag across others. WordGuess's keyboard and the MixWords' hive can be used any number of times, so tapping a key twice types it twice.
- **Selecting** (word search): drag from a word's first letter to its last.

GridWords, WordSnake and WordRush have a **Dimensions** setting. WordSnake's tray of three or more dimensions is shown as slices side by side, a layer apart. Boards of three or more dimensions (GridWords', and each player's WordRush grid) have a **Flat / 3D** switch above the table, in every theme. Flat shows the board as 2D slices side by side. 3D shows it as a cube of cells that you turn by dragging, with a little momentum, and **Reset view** puts it back. Tiles and coordinate labels are billboards that always face you, so letters stay upright and readable at any angle. Drag tiles into the cube, or click a rack tile and then a cell. Cells next to tiles already placed win over cells that merely line up in front of them, and **Layer** focuses one layer along z, fading the rest, to reach cells deep inside. A fourth dimension repeats the cube side by side. WordRush' grids only show the part around their tiles, flat or as a cube.

The games, and the settings offered for each, come from their YAML definitions (`ts/core/games`), so a game added there shows up here with its settings.

Turn-based games can be played hot seat. Enter player names when dealing, and the screen hides each player's tiles until they're ready.

## Writing games

**New game** can also write games: **Write a game from this one** opens the game editor with a copy of the chosen game (under a new id), and **New game file** with a small one to start from. Games are YAML files in the [game file format](../core/games/README.md). The editor checks the file as you type, against the game file schema and then by reading the game and dealing a trial of it, so problems like a misspelled component or a check that needs a component the game doesn't have are listed with their lines, and their line numbers are marked. Click a problem to go to it. Beside the file are hints from the schema for wherever the cursor is: what the setting is, what values it takes and its default, and what can go inside it, with each click adding the key. Tab indents, and Enter keeps the indentation (one more after a key that opens a map).

**Save and choose** saves the game in this browser and goes back to **New game** with it chosen, among **Your games**, where it's played like any other, and can be edited or deleted. Games for several players can be hosted online too: the definition is sent to the other players, so they don't need the game. **Download** saves the game file, to share it or to play it from a terminal (`npm run tui -- -g <id>.yaml`), and **Open a game file** in **New game** opens one in the editor. The editor (with its YAML parser and schema validator) is only downloaded when it's opened. The validator is compiled from the game file schema ahead of time (`npm run validator`, run before `dev` and `build`; a test checks it's current), so the page never compiles code at runtime, which the [apps](../tauri) forbid.

## Playing online

Games for several players, whether taking turns (GridWords and its variants, AnaGrams) or everyone at once (WordSnake and its variants, WordRush), can be played with each player at their own screen, over WebRTC data channels, with no game server. In **New game**, choose **Host online**, pick the game and how many players, and **Invite players**. For each seat there's an invite, as a QR code and as a code of about 120 characters. A player scans the QR code with their phone's camera, which opens this page ready to join, or chooses **Join online** and pastes the code (or presses **Scan a QR code**, which in the apps is the way to scan). Joining gives them a reply, again as a QR code and a code: hold their phone up to your camera with **Scan reply**, or paste the code they send you. The game starts once everyone's in. Any seat can be given to the computer instead (easy, medium or hard), which joins and plays like anyone else; to play against the computer alone, host a game and give it every other seat.

With a motli server, the host's lobby also shows a **QR code** of its link (with the password, if it has one), so players in the same room join by scanning it with their phone's camera, which opens this page ready to join. The link has to reach the page from the phones, so it won't work for a page opened at `localhost` (the lobby says so): open it at the computer's network address instead, e.g. with `npm run web -- --host`.

To put the board on a shared screen, like a TV, check **Just show the board** when hosting. That screen then doesn't play: every seat is for a player at their own screen (or the computer), and it follows the game, showing only what's public (no one's rack), with whose turn it is, the log and chat, and Play again once it's over. In core, it joins the relay as a watcher (`{ type: "join", watch: true }`), which hears everything but takes no seat and can't play or chat.

Codes carry only what connecting needs (the ICE credentials, the DTLS certificate's fingerprint and role, and the addresses to try), packed into bytes by core's `net/codes`, and each side writes the full session description out again from them. Codes from before (`motli:`, the whole description deflated, about 600 characters) are still read. Scanning needs a camera and a page opened over https (or at localhost); the browser's own barcode detector reads codes where there is one, and jsQR, downloaded only when a scanner opens, everywhere else.

Browsers and terminals use the same codes, so players can join a browser's game from a terminal (`npm run tui -- --join <code>`) and the other way round. A browser's settings name the data files rather than paths, which terminals look up among the generated data. A browser can only join games using the dictionary and tiles it serves (the defaults).

Each surface runs its own copy of the game, from the same seed, and the host's relay puts everyone's plays in one order. Plays are checked before they're sent, so a word that isn't valid, or one that needs a choice of where to go, never leaves your screen.

Under **Connection settings**, STUN servers find your public address (Google's, by default; clear it for players on the same network), and a TURN server relays traffic for networks that block direct connections. The TURN credential isn't remembered. Connecting to a terminal can take up to half a minute, since terminals can't use the private `.local` addresses browsers give out and try other routes first.

## Themes

- **Minimal**: flat paper tiles.
- **Midnight**: dark, glowing tiles.
- **Tabletop 3D**: resin tiles on a wooden board, rendered with three.js via @react-three/fiber. Each tile is a spring: it tips as it's carried, arcs when it travels, and squashes slightly when it lands. Tiles keep their identity between racks and boards, so a typed word flies from the rack into place. Drops are hit-tested by raycasting onto the table. three.js is only downloaded when this theme is used.

## Colors

Every game is drawn from one color scheme per theme, in `src/ui/palette.ts`, built from one base palette: molten lava (#780000), brick red (#c1121f), papaya whip (#fdf0d5), deep space blue (#003049) and steel blue (#669bbc). Each theme defines its page and table, and the same set of colors made from that base: lava, brick, sand, navy and steel, plus pine (a deep, slightly blue green that goes with them), each in a soft and a strong shade suited to the theme. Reds read as errors, so they're kept to boards (bonus cells) and never mark tiles. Minimal is navy ink on papaya paper, Midnight is papaya on deep navy with steel and brick lights, and the tabletop puts papaya tiles on a cream board over deep blue cloth, with pine buttons.

Games don't get colors or shapes of their own, and the colors deliberately don't imitate any game's. Core marks tiles and cells with semantic colors, which become tones, and one mapping (the same in every theme) says which color each tone and role uses:

- bonus cells, from least to most: one ramp of soft steel, strong steel, navy, lava
- good, near and miss (e.g. WordGuess's letters): pine, navy, sand
- tiles picked out (being spelled in WordSnake and AnaGrams): pine
- tiles placed but not yet played: soft pine

So MixWords' required letter is just a tile in the near tone. The flat themes get the palette as CSS custom properties, and the 3D table and volumes read it directly. Theme CSS only adds the finish: shapes, shadows and Midnight's gradients. The tabletop's wood, felt and lights belong to its scene rather than the palette.

## Sound

Every sound is synthesized with the Web Audio API, so there are no audio files. Each theme has its own pack: woody clacks with a settling knock for the tabletop, soft taps for minimal, and echoing blips for midnight. Pitch and level vary slightly on every play, so repeated drops don't sound mechanical. A played word gets a clack per tile, then a chime that grows with the score. The speaker button mutes it all, and the setting is remembered.

## Layout

- `src/game`: the parts shared by both renderers, which don't depend on React. They cover setting up games, sorting tile sets into boards and racks, laying out boards (including slices of boards with more dimensions, and cropped wordrush grids), and turning pending tiles into commands. `useGame` runs a game's `Repl` from core.
- `src/flat`: the HTML table, for minimal and midnight.
- `src/three`: the three.js table.
- `src/audio`: sound.
- `src/ui`: the top bar, the command bar, and dialogs.
