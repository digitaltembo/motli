# @motli/web

A browser surface for motli's games, built with React and Vite.

```sh
npm run web            # from the repo root, then open the printed URL
npm run build --workspace ts/web   # a static build in ts/web/dist
```

The dictionaries and tile sets come from `go/corpus/data`. They aren't checked in, so generate them with the corpus tools first. The dev server serves them at `/data/`, and builds copy in only the three files the app loads.

## Playing

Typing works everywhere, just like the cli and tui. Letters and commands go into the bar at the bottom, Enter submits, Backspace deletes, Esc clears (or recalls placed tiles), and ↑/↓ step through earlier inputs. `/help` explains the current game, and `/new` starts another.

Each game can also be played with a pointer:

- **Placing** (scrabble, nd-scrabble, bananagrams): drag tiles from your rack onto the board, or click a tile and then a cell. Placed tiles stay pending until you press Enter or **Play**. They're turned into the same `<word> <position>` command you'd type, including tiles already on the board in that line. Click or drag a pending tile to take it back, or press **Recall**. In bananagrams you can also drag played tiles back to your hand (`/lift`) or to another cell.
- **Spelling** (wordle, boggle, spelling bee, anagrams): tap tiles to spell, and the word appears as tiles in the bar at the bottom. Click a tile there to take it out, or press Backspace. In games where each tile can only be used once (boggle, anagrams), tiles in the word take the theme's highlight color, and tapping one again takes it back out. Typed letters mark tiles too; in boggle the marked tiles trace a path of adjacent tiles through the whole word. In boggle you can also press a tile and drag across others. Wordle's keyboard and the spelling bee's hive can be used any number of times, so tapping a key twice types it twice.
- **Selecting** (word search): drag from a word's first letter to its last.

Boards of three or more dimensions (Scrabble in 3D) have a **Flat / 3D** switch above the table, in every theme. Flat shows the board as 2D slices side by side. 3D shows it as a cube of cells that you turn by dragging, with a little momentum, and **Reset view** puts it back. Tiles and coordinate labels are billboards that always face you, so letters stay upright and readable at any angle. Drag tiles into the cube, or click a rack tile and then a cell. Cells next to tiles already placed win over cells that merely line up in front of them, and **Layer** focuses one layer along z, fading the rest, to reach cells deep inside. A fourth dimension repeats the cube side by side.

Turn-based games can be played hot seat. Enter player names when dealing, and the screen hides each player's tiles until they're ready.

## Playing online

Scrabble, Scrabble in 3D and Anagrams (taking turns), and Boggle and Bananagrams (everyone at once) can be played with each player at their own screen, over WebRTC data channels, with no game server. In **New game**, choose **Host online**, pick the game and how many players, and **Invite players**. For each seat there's an invite code to send to a player. They choose **Join online** and paste it, which gives them a reply code to send back for you to paste. The game starts once everyone's in.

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
- good, near and miss (e.g. Wordle's letters): pine, navy, sand
- tiles picked out (being spelled in Boggle and Anagrams): pine
- tiles placed but not yet played: soft pine

So the spelling bee's required letter is just a tile in the near tone. The flat themes get the palette as CSS custom properties, and the 3D table and volumes read it directly. Theme CSS only adds the finish: shapes, shadows and Midnight's gradients. The tabletop's wood, felt and lights belong to its scene rather than the palette.

## Sound

Every sound is synthesized with the Web Audio API, so there are no audio files. Each theme has its own pack: woody clacks with a settling knock for the tabletop, soft taps for minimal, and echoing blips for midnight. Pitch and level vary slightly on every play, so repeated drops don't sound mechanical. A played word gets a clack per tile, then a chime that grows with the score. The speaker button mutes it all, and the setting is remembered.

## Layout

- `src/game`: the parts shared by both renderers, which don't depend on React. They cover setting up games, sorting tile sets into boards and racks, laying out boards (including slices of boards with more dimensions, and cropped bananagrams grids), and turning pending tiles into commands. `useGame` runs a game's `Repl` from core.
- `src/flat`: the HTML table, for minimal and midnight.
- `src/three`: the three.js table.
- `src/audio`: sound.
- `src/ui`: the top bar, the command bar, and dialogs.
