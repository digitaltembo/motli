# Motli TUI

Full screen terminal interface for playing motli games. The screen is redrawn in place after
every command instead of scrolling: the board on the left, a log of recent commands and results
on the right (or below, in narrow terminals), and an input line at the bottom.

```
npm run tui -- -g gridwords --players ann,bob
```

Takes the same options as the [cli](../cli) (`--help` lists them). Keys:

- Enter: submit, ↑/↓: previous inputs, ←/→/Home/End/Ctrl-A/Ctrl-E/Ctrl-U: edit the input
- PgUp/PgDn: scroll boards taller than the terminal
- `` ` ``: shuffle your tiles, in games that allow it
- Ctrl-C or /exit: quit
- /replay: once the game is over, play it again with the same settings and players (and new tiles)

Networked games work the same as in the cli (`--host`, `--join`, `--name`, `--webrtc`, and `--new-lobby` on a motli server), and the two
surfaces can be mixed: each player sees only their own rack, and waits for their turn.

In hot-seat multiplayer games with private racks, the screen hides the racks between turns until the
next player presses enter. Needs an interactive terminal; to pipe moves in, use the cli.
