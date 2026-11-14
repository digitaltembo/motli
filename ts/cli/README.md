# Motli CLI

Line-by-line terminal interface for playing motli games, which can also have moves piped in.

```
npm run cli -- -g wordle
npm run cli -- --help        # every option
```

## Multiplayer

- **Hot seat:** `--players ann,bob` (or `--players 2`) for the turn-based games (scrabble,
  nd-scrabble, anagrams), passing the keyboard between turns.
- **Same computer, separate terminals:** `--host` in one terminal and `--join` in the others,
  connected over a unix domain socket. Also works for boggle and bananagrams, played at the
  same time.
- **Different computers:** `--host --webrtc`. For each seat, the host prints an invite code to
  send to a player (by chat, email, ...). The player runs `--join <invite code>` (or
  `--join --webrtc` to paste it when asked) and sends back the reply code it prints, which the
  host pastes. Players then connect directly, peer to peer, over WebRTC data channels; there's
  no game server.
  - Finding a direct route uses a public STUN server (Google's by default; `--stun <urls>`, or
    `--stun none` on one network). Some networks block direct connections: then one side needs
    a TURN server to relay through (`--turn turn:host:3478 --turn-username u --turn-credential p`).
  - Codes contain your network addresses, so only send them to the people you're playing with.

The tui takes the same options, and the two can be mixed in one game.
