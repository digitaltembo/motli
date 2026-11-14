# Motli

Motli is a series of Node and Go packages with the aim of building _every possible tile-based word game_. Because words are fun

Package directory:

- [core](./ts/core) NPM package implementing the core structure, rules, and logic for use in motli
- [cli](./ts/cli) a simple line-by-line terminal interface for playing the games (`npm run cli -- -g <game>`), which can also have moves piped into it
- networked multiplayer for scrabble, nd-scrabble and anagrams (taking turns) and boggle and bananagrams (everyone at once): each player plays from their own terminal (cli or tui), connected over a unix domain socket. Host with `npm run tui -- -g scrabble --host` (`--players 3` for more than two), and join from other terminals with `npm run tui -- --join`. Add `--webrtc` to host for players on other computers, connected peer to peer over WebRTC data channels: the host sends each player an invite code, and they send a reply code back
- [tui](./ts/tui) a full screen terminal interface for playing the games, which redraws in place instead of scrolling (`npm run tui -- -g <game>`)
- [web](./ts/web) a React surface for playing the games in a browser, in three themes (minimal, midnight, and a three.js tabletop), with synthesized sound. Type as in the terminal, or drag tiles into place. Play online with others in browsers or terminals, over the same WebRTC invite codes (`npm run web`)
- [corpus](./go/corpus/) golang package with tools for creating and analyzing word corpora for the purposes of word games write large, and motli in particular

See [NOTES.md](./NOTES.md) for miscellaneous not-fully-categorized thoughts around what went into this, what should go into this, etc
