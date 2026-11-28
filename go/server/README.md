# server

An optional web server for motli. Every surface works without it: online games still connect peer to peer with hand-swapped invite codes, and set puzzles are still shared as files. When the web app finds a server (`GET /api/info`), it also offers:

- **the web app**, served from `ts/web/dist`. Paths that aren't files fall back to `index.html`, and hashed assets are cached for good
- **STUN and TURN** on one port, over UDP and TCP, using [pion/turn](https://github.com/pion/turn). TURN credentials are short-lived and made from a secret (the "TURN REST API" scheme, which coturn also uses), so nothing is stored. By default TURN won't relay to private or loopback addresses
- **lobbies**: the host gets a 5-character code (from an alphabet without 0/O/1/I/L), with an optional password. Players join with the code, and the server passes the usual `motli:` invite and reply codes between them over websockets. The game itself still runs peer to peer. The lobby closes when every seat is taken or the host leaves. Lobbies have addresses, like `motli.example/K7QXM`: terminals host with `--new-lobby motli.example` and join with `--join motli.example/K7QXM`, and the same address opens the lobby in a browser, ready to join
- **shared games** (`/api/games`): game definitions, as their YAML, saved by an 8-character id. A link (`/?game=<id>`) opens the game in the editor, to save as one of your own
- **shared set games** (`/api/sets`): puzzles written for a game, as the shared puzzles file core's `encodeSharedGame` writes, kept apart from games in a store of their own. A link (`/?set=<id>`) plays the current puzzle. Sets can't be listed, so their answers are only seen by people who have the id

  Whoever shares something gets a token for changing or taking it down, and only its hash is kept. The web app keeps those tokens in the browser that shared, and lists what it shared under **Shared online…**: a game is edited in the editor (Update shared game / Stop sharing), and a set is reopened in the puzzle panel to update in place, keeping its link and its seed

## Running

```sh
npm run build --workspace ts/web   # the app it serves
cd go/server
go run . --public-ip <your public IP>
```

Then open http://localhost:8080. To use the server with the Vite dev server instead, run `MOTLI_SERVER=http://localhost:8080 npm run web`, which proxies `/api` (websockets included). Builds that aren't served by the server itself (e.g. the Tauri apps) can point at one with `VITE_MOTLI_SERVER=https://…` at build time.

Run `go run . --help` for every flag. Each flag can also be set in the environment, e.g. `MOTLI_TURN_SECRET`. The ones that matter in production:

| flag            | default         | what it's for                                                                   |
| --------------- | --------------- | ------------------------------------------------------------------------------- |
| `--addr`        | `:8080`         | HTTP                                                                            |
| `--turn`        | `:3478`         | STUN/TURN, UDP and TCP; empty to turn them off                                  |
| `--public-ip`   | outbound LAN IP | the address relayed traffic is sent from; must be reachable by players          |
| `--relay-ports` | `49152-65535`   | UDP ports for relays; open them in the firewall                                 |
| `--turn-secret` | random at start | set it so credentials survive restarts, or to share it with coturn              |
| `--data`        | `./data`        | where shares are kept, one JSON file each                                       |
| `--trust-proxy` | off             | read client IPs from `X-Forwarded-For` (for rate limits) behind a reverse proxy |

Opening lobbies, looking them up, getting ICE credentials and making shares are all rate-limited per client IP.

## API

- `GET /api/info`: what the server offers
- `GET /api/ice`: `{stun, turn: {urls, username, credential}, expires}`, in the same shape as the web app's `IceOpts`
- `GET /api/lobbies/new` (websocket): host a lobby. `GET /api/lobbies/{code}/join` (websocket): join one. `GET /api/lobbies/{code}`: what the host says about it, and whether it needs a password. The message protocol is documented in [internal/lobby](./internal/lobby/lobby.go)
- `POST /api/games`, `GET|PUT|DELETE /api/games/{id}` and `GET /api/games/{id}/raw` (the YAML, e.g. for a terminal's games folder), and the same under `/api/sets` (e.g. `curl …/api/sets/<id>/raw > week1.motli` for the cli's `--shared`). See [internal/shares](./internal/shares/shares.go)

## Tests

```sh
go test -race ./...
```

The tests run real STUN binding and TURN allocation against the server, and the full lobby signalling flow over websockets. Set games are checked against `internal/shares/testdata/wordguess.set`, a fixture written by core's own `encodeSharedGame`.
