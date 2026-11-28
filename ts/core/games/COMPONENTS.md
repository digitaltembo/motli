<!-- Generated from the components' own docs by `npm run games`; edit those instead -->

# Components

What games are made of. Each is listed under the part of a game's YAML it goes in, with the parameters it takes (written with dashes, e.g. `min-length`) and their defaults. See [README.md](README.md) for how games are written.

## The table: tiles and boards set out before play

`table`

### bag

The tiles the game is played with, face down, to draw from.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"bag"` | Name of the tile set |
| `title` | `"bag"` | What it's called |
| `shuffle` | `false` | Shuffle the tiles first (for games that take them in order) |

### board

An empty board of cells to place tiles on, with bonus cells.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"board"` | Name of the tile set |
| `size` | `15` | Cells along each side (odd, for boards with a center); ignored for drawn layouts |
| `dimensions` | `2` | Number of dimensions: 2 for a flat board, 3 for a cube... |
| `layout` | `"none"` | Bonus cells: "standard" (scaled to the board's size and dimensions), "alternate" (15 by 15 only), "diamond" (11 by 11 only, with quadruple word squares in the corners), "none", or drawn as text, a line per row, with "." for plain cells and bonus symbols (d t D T) elsewhere |
| `mirror` | `false` | Whether a drawn layout is the top left quarter of the board (up to and including the middle), mirrored to make the rest |
| `bonuses` | `{}` | What bonus symbols do, added to or replacing the standard d (DL, letter x2), t (TL, letter x3), D (DW, word x2) and T (TW, word x3): e.g. {q: {letter: 4, label: QL, kind: 2}}. kind (1 to 4) is the color, and each kind does one thing |
| `start` | `"none"` | A cell the first word must cover |
| `title` | `"board"` | What it's called |
| `each-player` | `false` | Give each player their own (e.g. wordrush' grids) |
| `crop` | `false` | Only show the part of the board in use |

### rack

Each player's tiles to play from.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"hand"` | Name of the tile set |
| `size` | `7` | How many tiles it holds; null for a hand that holds any number |
| `deal` | `null` | Tiles drawn at the start (the size, by default), or by number of players, e.g. {1-4: 21, 5-6: 15, 7+: 11} |
| `from` | `"bag"` | Where tiles are drawn from |
| `title` | `"rack"` | What it's called |
| `sorted` | `false` | Show the tiles in alphabetical order |

### dealt-grid

A square grid (or cube, or more dimensions) of tiles drawn at random from the tile set, face up. A grid with more cells than the tile set has tiles reuses them, as dice would.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"board"` | Name of the tile set |
| `size` | `4` | Tiles along each side |
| `dimensions` | `2` | Number of dimensions: 2 for a square grid, 3 for a cube... |
| `qu` | `true` | Turn "q" tiles into "qu", since a lone q is nearly unplayable |
| `letters` | `null` | Specific letters, one per cell row by row, instead of random tiles (scored as the tile set scores them) |

### pool

Tiles face up in the middle of the table, for anyone to use.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"pool"` | Name of the tile set |
| `title` | `"pool"` | What it's called |

### letter-puzzle

A set of distinct letters, the first of them required in every word, chosen so that there are plenty of words to find.

| Parameter | Default | |
| --- | --- | --- |
| `name` | `"letters"` | Name of the tile set |
| `letters` | `7` | How many distinct letters |
| `required` | `1` | How many of the letters (the first ones) are required tiles, which every word must use |
| `min-answers` | `15` | Fewest words a puzzle may have |
| `exclude-s` | `true` | Leave out "s", which makes plurals of everything |
| `given` | `null` | Specific letters to use, required tiles first, instead of a random puzzle |

### hidden-words

A grid of letters with words hidden in it, and the list of words to find.

| Parameter | Default | |
| --- | --- | --- |
| `size` | `12` | Width and height of the grid (at most 26) |
| `count` | `10` | How many words to hide |
| `min-length` | `4` | Shortest hidden word |
| `max-length` | `8` | Longest hidden word |
| `diagonals` | `true` | Whether words can run diagonally |
| `backwards` | `true` | Whether words can run backwards |
| `words` | `null` | Specific words to hide, instead of random ones |
| `grid` | `null` | The whole grid, its letters row by row, instead of filling it in around the words; the words must each be in it once |

### secret-word

Words chosen at random and kept hidden, for players to guess (one, or several to guess all at once).

| Parameter | Default | |
| --- | --- | --- |
| `length` | `5` | How many letters each has |
| `count` | `1` | How many words there are, each guessed on its own board |
| `answer` | `null` | A specific word, instead of a random one |
| `answers` | `null` | Specific words, instead of random ones (setting how many there are) |

### guess-grid

Rows to write guesses of the secret word in, one per guess (a board of them per word, when there are several), and a keyboard showing what's known about each letter.

| Parameter | Default | |
| --- | --- | --- |
| `rows` | `6` | How many guesses there are |
| `keyboard` | `["qwertyuiop","asdfghjkl","zxcvbnm"]` | Rows of keys |

## As each turn starts

`turns.start`

### flip

As each turn starts, a tile is turned face up from the bag into the pool.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"bag"` | Face down tiles |
| `to` | `"pool"` | Where they're flipped to |

## Making a play: how a word is made (one per game)

`turn.play.make`

### place

Place a word on a board with tiles from a rack, as '<word> [position]'. Without a position, the places it fits (passing the checks) are offered.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"hand"` | The rack tiles come from |
| `to` | `"board"` | The board they go on |
| `lines` | `null` | Which ways words run on a 2d board: any of across, down, diagonal-down, diagonal-up (default across and down). On bigger boards, words run along every axis |
| `diagonals` | `false` | Whether words also run diagonally (on a 2d board), adding diagonal-down and diagonal-up to the lines |
| `center-first` | `false` | Put a first word typed without a position in the middle of the board |
| `max-choices` | `9` | Most places to offer when a word fits in several |

### trace

Type a word traced through adjacent tiles on a grid.

| Parameter | Default | |
| --- | --- | --- |
| `on` | `"board"` | The grid |
| `diagonals` | `true` | Whether diagonal tiles count as adjacent |
| `reuse` | `false` | Whether a tile can be used more than once in a word (though not twice in a row) |

### spell

Type a word spelled with a set of letters.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"letters"` | The letters to spell with |
| `reuse` | `true` | Whether a letter can be used any number of times in a word |

### guess

Type a guess of the secret word into the next row of the guess grid (on every board not yet solved).

### anagram

Claim a word made from pool tiles, or grow a word already claimed by rearranging it with pool tiles, as '<word> [<word it grows>]'.

| Parameter | Default | |
| --- | --- | --- |
| `pool` | `"pool"` | The face up tiles |
| `steal` | `true` | Whether other players' words can be grown (stolen), not just your own |

### mark-line

Mark a straight line of letters in a grid (across, down or diagonally) by typing the cells it starts and ends at.

## Checking a play: what it must satisfy

`turn.play.check`

### real-words

Every word a play forms must be in the dictionary.

### min-length

Words must be at least so long.

| Parameter | Default | |
| --- | --- | --- |
| `length` | `3` | Fewest letters a word can have |

### connected

A placed word must touch the tiles already on the board; the first must cover the board's start cell, if it has one.

### whole-grid

After each play, the whole board must be one connected group of real words.

### uses-letter

Every word must use a letter.

| Parameter | Default | |
| --- | --- | --- |
| `letter` | `"required"` | The letter, or "required" for the puzzle's required tiles |

### not-repeated

Each player can play each word once.

### hidden-word

A marked line must be one of the words hidden in the grid.

## Scoring a play

`turn.play.score`

### letter-values

Each word a placed play forms scores its letters' values, with the board's bonus cells.

| Parameter | Default | |
| --- | --- | --- |
| `bingo` | `null` | Extra points for playing this many tiles at once, e.g. {tiles: 7, points: 50} |

### by-length

Score words by their length.

| Parameter | Default | |
| --- | --- | --- |
| `table` | `{"3":1,"4":1,"5":2,"6":3,"7":5,"8+":11}` | Points by length, e.g. {"3": 1, "5": 2, "8+": 11}; "length" scores the word's length |
| `every-letter-bonus` | `null` | Extra points for a word using every letter of the puzzle |
| `shared` | `"score"` | With several players playing at once: whether words found by more than one player still score, or cancel out at the end |

### per-word

Every word scores the same.

| Parameter | Default | |
| --- | --- | --- |
| `points` | `1` | Points for each word |

### tiles-owned

Each player's score is the number of tiles in the words they hold.

## After a play

`turn.play.then`

### refill

Draw tiles to fill the rack back up.

| Parameter | Default | |
| --- | --- | --- |
| `rack` | `"hand"` | The rack |
| `from` | `"bag"` | Where tiles are drawn from |

### mark-letters

Mark each letter of a guess, and its key: right letter in the right place, in the secret word elsewhere, or not in it. With several words, each key is marked for each board. Or, with marks: counts, mark only how many letters are right, beside the row, and not which (keys are just marked used).

| Parameter | Default | |
| --- | --- | --- |
| `marks` | `"letters"` | letters: mark each letter of a guess, and its key. counts: beside each guess, only as many marks as there are letters in the right place, and then letters in the word elsewhere, without saying which; keys are only marked as used |

### mark-found

Color a found hidden word in the grid and the list.

### rank

Ranks by the share of the puzzle's points earned, shown as words are found.

| Parameter | Default | |
| --- | --- | --- |
| `ranks` | `{"starter":0,"novice":0.02,"apprentice":0.05,"regular":0.1,"skilled":0.2,"adept":0.3,"expert":0.45,"master":0.6,"wordsmith":0.75}` | Each rank's name, and the share of the most points possible it takes (0 to 1), from lowest to highest |

## Committing plays

`turn.play.commit`

### draw

Plays stay on the board, unscored, until /draw: once the hand is empty and the grid valid, everyone draws a tile; drawing when the tiles run out wins.

| Parameter | Default | |
| --- | --- | --- |
| `hand` | `"hand"` | Players' hands |
| `bag` | `"bag"` | Where tiles are drawn from |

## Instead of playing: what uses up a turn

`turn.instead`

### swap

/swap <letters>: trade tiles from the rack for new ones from the bag, using up the turn.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"hand"` | The rack |
| `to` | `"bag"` | The bag |
| `min-in-bag` | `7` | Fewest tiles the bag must hold to swap |

### pass

/pass: skip your turn.

## Any time: commands that don't use up a turn

`anytime`

### shuffle

/shuffle: shuffle your tiles.

| Parameter | Default | |
| --- | --- | --- |
| `set` | `"hand"` | The tiles to shuffle |
| `keep-first` | `0` | How many tiles at the start to leave where they are (e.g. a puzzle's required tiles) |

### flip

/flip (or an empty line): turn a tile face up from the bag into the pool, unless tiles are flipped as each turn starts.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"bag"` | Face down tiles |
| `to` | `"pool"` | Where they're flipped to |

### lift

/lift <position> [count]: take tiles back from the grid into the hand.

| Parameter | Default | |
| --- | --- | --- |
| `from` | `"grid"` | The grid |
| `to` | `"hand"` | The hand |

### swap

/swap <letter>: put a tile back, drawing more in exchange.

| Parameter | Default | |
| --- | --- | --- |
| `hand` | `"hand"` | The hand |
| `bag` | `"bag"` | Where tiles go back to |
| `cost` | `3` | Tiles drawn in exchange |

### words

/words: list the words you've found.

### count-hint

/hint: count the words left, by their first two letters.

### start-hint

/hint: highlight the first letter of a hidden word not yet found.

### end

/end: finish the game now.

| Parameter | Default | |
| --- | --- | --- |
| `doc` | `null` | What /end is described as |

## The end: how games finish

`end`

### out-of-tiles

The game ends when a player uses their last tile with the bag empty; the others' leftover tiles go to them.

| Parameter | Default | |
| --- | --- | --- |
| `hand` | `"hand"` | Players' racks |
| `bag` | `"bag"` | The bag |

### idle-turns

With several players, the game ends when every player goes some turns in a row without playing (passing or swapping).

| Parameter | Default | |
| --- | --- | --- |
| `rounds` | `2` | Turns in a row each player goes without playing |
| `when` | `"always"` | Only once the bag is empty, or any time |
| `bag` | `"bag"` | The bag |

### time-limit

The game ends once time runs out; plays entered late don't count.

| Parameter | Default | |
| --- | --- | --- |
| `seconds` | `180` | Seconds to play; 0 for no limit |

### all-found

The game ends once every word there is to find (a puzzle's answers, or the words hidden in a grid) is found; ending early shows what was missed.

### solved

The game ends when every secret word is guessed, scoring a point for each row left after each, and one for the row it was guessed in.

### out-of-guesses

The game ends, lost, when every row of the guess grid is used.

### leftovers

When the game ends, the value of the tiles left in each player's rack is taken off their score.

| Parameter | Default | |
| --- | --- | --- |
| `rack` | `"hand"` | Players' racks |
