# Motli CLI

Line-by-line terminal interface for playing motli games, which can also have moves piped in.

```
npm run cli -- -g wordguess
npm run cli -- --list        # the games, and the settings each takes
npm run cli -- -g wordsnake --set size=5 --set time=0
npm run cli -- -g gridwords --dimensions 3   # a cube of a board (also wordsnake, wordrush)
npm run cli -- -g my-game.yaml   # a game of your own (see ts/core/games/README.md)
npm run cli -- --help        # every option
```

`--size`, `--time`, `--length`, `--dimensions` and `--words` are short for `--set <name>=...`, and `--alternate-board` for `--set layout=alternate`.

## Computer players

```
npm run cli -- -g gridwords --computers 1                  # you against the computer
npm run cli -- -g wordsnake --computers 3 --difficulty hard
npm run cli -- -g anagrams --host --players 2 --computers 1   # two people and a computer
```

`--computers <n>` seats that many computer players, at `--difficulty` easy, medium (the default) or hard. They're seated in the game's relay like any other player, so they play the same way in every game, and with `--host` they play alongside the people who join (`--players` is then how many people). In games taking turns they play when it's their turn; in games played at once (wordsnake, wordrush) they play as they go, quicker the harder they are. In any game, `/suggest` asks the computer what it would play.

Once a game is over, `/replay` plays it again with the same settings and players, and a new random seed. In networked games, anyone can replay for everyone (computers included), as long as no one has left.

## Multiplayer

- **Hot seat:** `--players ann,bob` (or `--players 2`) for the turn-based games (gridwords and
  its variants, anagrams), passing the keyboard between turns.
- **Same computer, separate terminals:** `--host` in one terminal and `--join` in the others,
  connected over a unix domain socket. Also works for games played at the same time, like
  wordsnake and wordrush. A game from a YAML file is sent to the other players.
- **Different computers:** `--host --webrtc`. For each seat, the host prints an invite code to
  send to a player (by chat, email, ...). The player runs `--join <invite code>` (or
  `--join --webrtc` to paste it when asked) and sends back the reply code it prints, which the
  host pastes. Players then connect directly, peer to peer, over WebRTC data channels; there's
  no game server.
  - Finding a direct route uses a public STUN server (Google's by default; `--stun <urls>`, or
    `--stun none` on one network). Some networks block direct connections: then one side needs
    a TURN server to relay through (`--turn turn:host:3478 --turn-username u --turn-credential p`).
  - Codes contain your network addresses, so only send them to the people you're playing with.
- **Different computers, with a motli server** ([go/server](../../go/server), e.g. at
  motli.example): `--new-lobby motli.example` opens a lobby and prints its address, e.g.
  `motli.example/K7QXM`. Players join with `--join motli.example/K7QXM`, from a terminal, or open
  the same address in a browser. The server passes the invite and reply codes along, so nobody
  pastes anything; the game is still played peer to peer, and the server offers its own STUN and
  TURN servers. `--lobby-password <pw>` sets a password when hosting, or gives it when joining (it's
  asked for otherwise). Browsers hosting a lobby show the address to join with from a terminal.

The tui takes the same options, and the two can be mixed in one game.
