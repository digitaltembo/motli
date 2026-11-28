## TODO

- [ ] Name
  - motli, palavra, logos, palabra, glyph, graph, polygraphy, glot, omniglyph, glif, glyf, graf, grafic, motli.us, moti, the word, typography, tegula
  - motli:
    - 'mot'ly, as in adverb-to-do-with-mot, word in french, bon mot in english
    - motley - as in assorted, vareity
    -
- [ ] tileset search as linked list instead of concated arrays
- [ ] addString replace blanks
- [ ] addString go around non-blanks ("azure" from source "az_re" with destination "u" -> azure)
- [ ] addCharacter
- [ ] register the events a rule listens to
- [ ] corpus work
  - [ ] english
  - [ ] tile analysis
  - [ ] word analysis
- [ ] setting
- [ ] high scores
- [ ] multiplayer
- [ ] yaml-based rulesets, more parameterization

## SURFACES

- [x] CLI (ts/cli)
- [x] TUI
- [x] web (ts/web): react, with a three.js theme. Hot seat, and online over WebRTC (NetSession and Relay from core, with browser data channels; same codes as the cli/tui)
- [ ] chatbot
- [ ] tauri surface supporting desktop and mobile
- [ ] embedded - arduino? esp32?

## EXTENSIONS

- [ ] golang impl of backend
- [x] networked multiplayer over a unix socket (turn-based games, wordsnake, wordrush)
- [x] networked multiplayer between computers: WebRTC data channels (werift), star around the host, copy-paste signaling
- [x] WebRTC signaling without pasting codes: lobbies on the optional go/server (5-character code + password, over websockets); pasting codes still works without it
- [ ] host migration, so a game survives the host leaving
- [ ] text chat across all surfaces
- [ ] audio and video chat on top of webrtc in web surface
- [x] vs computer - can we generalize an AI to play against in all rulesets..... (core/src/computer: each make component finds plays, which are checked with the game's own rules; computers join the host's relay as players, in three difficulties: `--computers` in the terminals, the host's lobby in the browser)
  - [ ] hot seat with computers (several people at one terminal, plus computers)

## GAMES

I mean maybe not all but I think they should come quick eventually

- [x] WordSnake
- [x] WordSnake but must be connected
- [x] wordguess
- [x] mixwords
- [x] gridwords (solo)
- [x] n-d gridwords
- [x] word search
- [x] anagrams (solo)
- [x] wordrush (solo)
- [ ] woordle
- [ ] quordle
- [ ] octurdle
- [ ] roguelite
- [ ] codenames??
- [ ] crossword??
- [ ] sudoku?
