# Motli

Motli is a series of Node and Go packages with the aim of building _every possible tile-based word game_. Because words are fun

Package directory:

- [core](./ts/core) NPM package implementing the core structure, rules, and logic for use in motli
- [games](./ts/core/games) every game is defined completely in its own YAML file, laid out by turn (what is on the table, who plays when, what a play consists of: how the word is made, checked and scored), from rule components shared between games, so new games and variants (diagonal gridwords, wordsnake reusing tiles, drawn boards...) can be written without code
- [cli](./ts/cli) a simple line-by-line terminal interface for playing the games (`npm run cli -- -g <game>`), which can also have moves piped into it
- computer players for every game, which play by typing input just as people do and join games as players like any other, easy, medium or hard (`--computers 1` in the cli or tui, or seated from the host's lobby in the browser; see [games](./ts/core/games/README.md#computer-players))
- networked multiplayer for gridwords and anagrams (taking turns) and wordsnake and wordrush (everyone at once): each player plays from their own terminal (cli or tui), connected over a unix domain socket. Host with `npm run tui -- -g gridwords --host` (`--players 3` for more than two), and join from other terminals with `npm run tui -- --join`. Add `--webrtc` to host for players on other computers, connected peer to peer over WebRTC data channels: the host sends each player an invite code, and they send a reply code back (about 120 characters each, short enough to paste in one message, and shown as QR codes in the browser)
- [tui](./ts/tui) a full screen terminal interface for playing the games, which redraws in place instead of scrolling (`npm run tui -- -g <game>`)
- [web](./ts/web) a React surface for playing the games in a browser, in three themes (minimal, midnight, and a three.js tabletop), with synthesized sound. Type as in the terminal, or drag tiles into place. Play online with others in browsers or terminals, over the same WebRTC invite codes, pasted or scanned as QR codes both ways (`npm run web`), by scanning a lobby's QR code, or with the board on a shared screen (a TV) while everyone plays from their phones
- [tauri](./ts/tauri) desktop and mobile apps: the web surface in a native window, with Tauri (`npm run app`)
- [server](./go/server/) an optional golang web server: serves the web app, runs STUN and TURN, opens lobbies so players join with a 5-character code instead of swapping invite codes, and saves game definitions and set games to share by link. Everything works without it
- [corpus](./go/corpus/) golang package with tools for creating and analyzing word corpora for the purposes of word games write large, and motli in particular

Text shown to players is kept apart from the code, in JSON files by key: what the games and online play say in [core](./ts/core/src/text/en.json), shared by every surface, and each surface's own in its `src/text/en.json` (the terminals' in the [cli's](./ts/cli/src/text/en.json), with a few more of the [tui's](./ts/tui/src/text/en.json), and the [web's](./ts/web/src/text/en.json), which the Tauri apps use too). `{name}` is filled in from values, and an entry can be `{ "one": ..., "other": ... }` to choose by `count`.

See [NOTES.md](./NOTES.md) for miscellaneous not-fully-categorized thoughts around what went into this, what should go into this, etc
