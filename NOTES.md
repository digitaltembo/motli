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
- [x] networked multiplayer over a unix socket (turn-based games, boggle, bananagrams)
- [x] networked multiplayer between computers: WebRTC data channels (werift), star around the host, copy-paste signaling
- [ ] WebRTC signaling without pasting codes (e.g. a room name over Nostr/MQTT, or a tiny websocket server)
- [ ] host migration, so a game survives the host leaving
- [ ] text chat across all surfaces
- [ ] audio and video chat on top of webrtc in web surface
- [ ] vs computer - can we generalize an AI to play against in all rulesets.....

## GAMES

I mean maybe not all but I think they should come quick eventually

- [x] Boggle
- [x] Boggle but must be connected
- [x] wordle
- [x] spelling b
- [x] scrabble (solo)
- [x] n-d scrabble
- [x] word search
- [x] anagrams (solo)
- [x] bananagrams (solo)
- [ ] woordle
- [ ] quordle
- [ ] octurdle
- [ ] roguelite
- [ ] codenames??
- [ ] crossword??
- [ ] sudoku?


