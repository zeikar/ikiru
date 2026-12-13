# The game

The optional game process (`pnpm game`). See also [Game pacing](./game-pacing.md),
on when play waits for the voice, and [Game protocol](./game-protocol.md), on the
messages between the game and the show.

How the character plays, `PLAY_STYLE` and `HIGH_LOW_STYLE`, is set in
`src/character.ts`. The figures here and in Game pacing were measured with the
bundled character's styles, and the tests keep the same settings in
`src/test-character.ts`, so they hold whoever the character is. Another style
plays to other figures.

A separate Node process (`src/game/`) on `127.0.0.1:3003` hosts game modules,
Minesweeper and High-Low. One task runs one game, a board or a deck, and one
task runs at a time; the start command picks the game. It talks to the show
over two planes on one port. "Brain" names three things here:
`src/game/brain.ts` is the A2A task lifecycle, `PlayerBrain` is the move
chooser, and the Character Brain is Charivo's cascade brain that speaks.

## Two brains

The **Player Brain** (in the game process) chooses moves. In
Minesweeper a solver opens every cell it can prove at the play style's skill,
and a language model is asked only to pick among near-tied forced guesses; in
High-Low a rule takes the likelier call on exact odds, and the model is asked
only on close calls and big pots (see [the High-Low player](#high-low-the-player)). The **Character
Brain** (the character, in the browser) narrates the play as her own, from second-person
game events such as "You opened D4". She never decides a move and the talker
issues no commands. The two are coupled: the show tells the game when the line
about a game event has started and when it is over, and the Player Brain waits
for that. High-Low waits for every line it sends, so no turn begins until the
line about the last one is over, and no card turns while any line is being
spoken or waits in the Director's queue; Minesweeper waits only at its decisive
moments, before a guess's click, after a big cascade, and before the next task (see [Game pacing](./game-pacing.md)).

## Modules

Paths are under `src/game/`.

| File                    | Role                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brain.ts` | The A2A task lifecycle: hosts the game modules, one game per task and one task at a time; the first module that claims a start command runs it |
| `lines.ts` | The game-neutral line both games offer: the draft, the candidate with its `gate` and `toEnd`, the spoken, gated and waited TTLs, and the helpers that build them (`gated` for a `high` line the game waits for, `waited` for one that keeps its urgency and is waited for until it is over) |
| `rng.ts` | The seeded PRNG both games use, for the mines and the shuffle. Imports nothing |
| `player.ts` | The `PlayerBrain` interface and the hybrid player, shared by both games; Minesweeper's `certainMove` and rule player |
| `llm-choice.ts` | One model call that picks among numbered options, for both games' LLM players: the request, its timeout, the per-task and per-process caps, and the usage log. The only game file with the key and the network call |
| `outbox.ts` | Every frame the game sends and all of its timing, including the waits for the character's lines and for a quiet floor, followed through the show's reports; one outbox for the process, whichever game runs |
| `minesweeper/game.ts` | Minesweeper as a module: the `start board` command, its play-style part, and the `board-result` artifact |
| `minesweeper/board.ts` | The rules: seeded board, first-click safety, cascade, flags, win and loss. Beginner is 9x9 with 10 mines, intermediate 16x16 with 40. Imports only `rng.ts` |
| `minesweeper/solver.ts` | Analysis of the public view, as deep as the skill allows: proven safe cells, proven mines, and the mine chance of every other hidden cell |
| `llm-player.ts` | Minesweeper's LLM player on `llm-choice.ts`: its prompt, and the cap and filter on the model's reason |
| `play-style.ts` | How the persona plays Minesweeper; the show sends it with each board. Imports nothing |
| `match.ts` | Plays one board: observe, analyze once per revision, ask the player, check, apply, publish |
| `salience.ts` | Minesweeper's lines: a pure ranking of what a move is worth saying, the second-person texts, and which lines the game waits for (`gate`) |
| `high-low/game.ts` | High-Low as a module: the `start high-low` command with its optional round, its style part, and the `high-low-result` artifact |
| `high-low/deck.ts` | The rules: a seeded 52-card deck of which `HIGH_LOW_CALLS` (10) calls are played, runs, pushes, busts, cash-outs and scoring, and the exact odds in every view. Imports only `protocol.ts` and `rng.ts` |
| `high-low/style.ts` | How the persona plays High-Low; the show sends it with each deck. Imports nothing |
| `high-low/player.ts` | What makes a turn decisive, the legal actions, and the rule player |
| `high-low/llm-player.ts` | High-Low's LLM player on `llm-choice.ts`: asked on decisive turns only, and its reply is the choice alone |
| `high-low/match.ts` | Plays one deck turn by turn: the opening line for the deck's round, then decide, check, apply, publish, the turn, reveal and banked frames, the `talkEvery` count of routine cards, and the waits for every line and for a quiet floor |
| `high-low/salience.ts` | High-Low's lines: the second-person texts and their urgencies, with the deck's two opening lines, round 1's and a later round's. Every line is one the game waits for until it is over |
| `server.ts`, `main.ts` | The HTTP and WebSocket listener; `main.ts` reads the key and builds each game's player |
| `protocol.ts`, `a2a.ts` | The wire shapes, the show's frames back to the game included; both import nothing the browser cannot load |

## The players

`PlayerBrain<O, A>` has one method, `decide(observation,
{ signal, deadlineAt })`, over the game's own observation type `O`, and answers
`{ action, reason, by }` where `by` is `rule`, `llm` or `fallback`.
Minesweeper's observation is the board's view with the solver's analysis;
High-Low's is the turn's view alone. In Minesweeper, kind (opening, certain,
guess) and risk are derived by the match from the solver, never reported by
the player. Three Minesweeper players ship:

- the rule player takes the certain move when there is one, else the
  lowest-risk guess
- the LLM player (`gpt-5.6-terra`, 6 s timeout, 150 completion tokens) picks one
  of at most four near-tied candidates and gives a short reason
- the hybrid player, which High-Low shares, asks the LLM only when
  `shouldUseLlm` says the turn is a real choice (`defaultShouldUseLlm`: no
  certain move, and two or more candidates within the play style's risk
  margin), else the rule player

A certain move has one definition, `certainMove`: a proven safe reveal, or a
proven unflagged mine when the play style flags mines. The match replaces any
other decision made while one exists with the rule pick, and replaces an illegal
or failed LLM answer with it too.

## Minesweeper: the solver and the skill

In `minesweeper/solver.ts`. The play style's `skill`
sets how far one analysis reasons, and the player sees nothing past it:

| Skill    | Deduction                                                  | Mine chances |
| -------- | ---------------------------------------------------------- | ------------ |
| `novice` | One number at a time                                       | Estimates    |
| `casual` | Also compares two numbers, one inside the other            | Estimates    |
| `expert` | Also enumerates each connected group of unknown cells      | Exact        |

What is proven is true at every skill; a lower one proves less, so it guesses
where an expert would not, and a mine can go off. At every skill, once every mine
is proven (flags do not count), the rest are proven safe. The expert's enumeration is bounded to 35
cells per group and 200,000 search nodes per analysis; past that its chances are
estimates too. Estimates are marked `exact: false`: the LLM prompt says so, and
the game's own guess texts then quote no odds. An LLM reason never may: at every
skill the prompt forbids it, and a reason with a digit or an odds word ("coin
flip", "chance", "likely", "half" and the like) is replaced with a neutral one.
Because the board may have held a provably safe
cell the player missed, the guess texts say "You saw no safe cell", never "had".
A flag is a belief, not a proof, so flagged cells stay unknowns.

Measured on 1,000 seeded boards per row (seeds 1 to 1,000), with the rule player
and the bundled character's style (centre opening, flags on, 0.05 margin). In seeds 1,001 to
4,000, taken 1,000 at a time, win rate and boards with a guess differed from this
table by up to 3.5 points (beginner `novice` boards with a guess: 37.4% in seeds
1,001 to 2,000):

| Board        | Skill    | Won   | Guesses per board | Boards with a guess | Guess turns with 2+ candidates | Guesses with a provably safe cell missed |
| ------------ | -------- | ----- | ----------------- | ------------------- | ------------------------------ | ---------------------------------------- |
| beginner     | `novice` | 87.7% | 1.03              | 33.9%               | 77.8%                          | 92.0%                                    |
| beginner     | `casual` | 95.0% | 0.26              | 18.4%               | 79.0%                          | 62.3%                                    |
| beginner     | `expert` | 95.7% | 0.13              | 9.6%                | 97.0%                          | 0%                                       |
| intermediate | `novice` | 58.7% | 3.21              | 76.3%               | 85.9%                          | 94.3%                                    |
| intermediate | `casual` | 82.8% | 0.88              | 46.5%               | 88.2%                          | 59.0%                                    |
| intermediate | `expert` | 87.5% | 0.46              | 29.9%               | 96.5%                          | 0%                                       |

The bundled character is a `novice`: the only level that guesses on most intermediate boards, and
it still wins more than half of them. No level guesses on most beginner boards,
so the panel starts on intermediate, to show her choose. The candidates column
is the share of guess turns that reach the LLM: about 2.8 per novice
intermediate board. 6.5% of those boards have more than 8 such turns, and the
per-task cap sends the rest to the rule pick.

## Minesweeper: the guess flow

A forced guess is announced before its click:

1. The turn waits for the game line she is speaking, if any, to end.
2. The player starts deciding and a face-only reflex notify (`speak: false`,
   `nervous`) goes out at once.
3. When the decision resolves, the pending cell is sent in a `board` frame and
   the announcement goes out: a gated line such as "You see no safe cell and
   will take D4", with affect `nervous`. An LLM call fits inside the hold, so
   the highlight is always seen.
4. The reveal waits for the later of the guess start plus the play style's hold
   (2 to 3 s) and the decision plus 1 s, then for the announcement's line to
   end.
5. The result is one self-contained second-person `notify` that names the cell
   and the outcome, so the talker needs nothing else. A safe result is routine
   commentary (`relieved`), gated only when it opened 15 cells or more; a boom
   or a win is the board's end line, which is gated.

How long steps 1 and 4 can wait is in [Game pacing](./game-pacing.md#minesweeper-gated-lines).

## High-Low: the rules

In `high-low/`. One task plays one 52-card deck, shuffled from the
task's seed. Aces are high; suits never matter.

- A deck is a series of runs. A card lies face up; each turn the player calls
  `higher` or `lower` on the next card, or cashes out.
- A card of equal rank is a push: it is turned, the run goes on, and the points
  do not change.
- A run starts at 100 points (`HILO_BASE_POINTS`). A right call multiplies it by
  the call's fair odds with pushes set aside,
  `(higher + lower) / cards on the called side`, counted over the cards still
  in the deck. The multiplier stays unrounded; a run's points are
  `round(100 x multiplier)`, capped at 999,999,999 (`HILO_MAX_POINTS`),
  because legal calls can multiply past the safe integers. No player here
  comes near it.
- Cashing out is allowed on any turn once the run has a right call. It banks
  the run's points, and the next run starts on the same face-up card.
- A wrong call busts the run: its points are lost, and the next run starts on
  the card that busted it.
- A deck plays `HIGH_LOW_CALLS` (10) calls from the 52-card shuffle. The cards
  past the last call stay face down, and still count in the odds, so a late
  call faces the whole deck's remaining mix. The last call ends the deck, and a
  run with a right call is then banked as it stands.

A single call that can win pays its odds, so that call is break-even on
average, before rounding and below the cap. A call on a side with no card
cannot win, and at the cap a right call adds nothing. This says nothing about
when to bank: every run starts on a fresh 100, so a cash-out also buys a new
stake. The rule player is a persona, not a score maximiser, and no test asserts
break-even.

## High-Low: the player

In `high-low/style.ts` and `high-low/player.ts`. Every
card turned is public, so each turn's view carries how many cards left are
higher and lower than the face-up card, and the player needs no analysis. The
show sends a High-Low style with each deck: `digest`, `hesitationMs`,
`closeMargin`, `bigPot` and `talkEvery`. The bundled character's (`HIGH_LOW_STYLE`) has a
0.1 close margin, a 300-point big pot, a 2.5 s hold and a `talkEvery` of 3.
`talkEvery` is how often a routine card gets a line (see [Game pacing](./game-pacing.md#high-low-every-line)):
an integer of at least 1, 3 when the style omits it, and 1 is a line on every
card. The call count and the round fit (see
[Rounds and the segment fit](./game-pacing.md#rounds-and-the-segment-fit)) are measured for that value, so a style that talks more
can have its last deck canceled as the segment ends. The match derives whether
a turn is decisive from the odds and the pot, never from the player, checked in
this order:

1. With no card left above or below the face-up card, every draw is a push and
   the turn is never decisive.
2. `pot`: the run has a right call and at least `bigPot` points, and the
   likelier call wins less than 80% of the time (`SURE_CALL`), pushes aside.
3. `close`: both calls can win, and their chances, pushes aside, differ by at
   most `closeMargin`.

So a 300-point run on an even call is a `pot` turn, not a `close` one. The rule
player cashes out on a `pot` turn and otherwise takes the likelier call,
`higher` on a tie and when only pushes are left. The hybrid asks the LLM on
decisive turns only. On a routine turn the match replaces any answer but the
rule's, and an illegal or failed answer becomes the rule pick, marked
`fallback`.

The LLM (`high-low/llm-player.ts`) is offered at most three options, higher,
lower and, once the run has a right call, cash out, each with its exact chance
and what it pays, beside the cards left, the run, the banked total and the
style's digest. It shares Minesweeper's model, 6 s timeout, 150-token
completion cap and call caps, with its own static prompt and a strict static
schema whose one field is `choice`. So the LLM's reply is the choice alone,
and no model text is spoken in High-Low: its lines are built from the
validated action and the deck, and give the kind of decision (a close call, or
a big pot she lets ride), the same whoever decided. Minesweeper narrates the
LLM's reason once it is capped and filtered; High-Low does not, because its
announcement is spoken before the card turns, and a reason such as "the next
card will beat this one" passes any word filter while predicting the outcome.

Measured with the rule player in the bundled character's style on seeds 1 to 1,000
(`high-low/player.test.ts`), at 10 calls a deck, the mean per deck:

| Per deck                                    | Mean    |
| ------------------------------------------- | ------- |
| Close calls                                 | 0.879   |
| Big pots                                    | 0.512   |
| Decisive turns                              | 1.391   |
| Decks with more decisive turns than the 8-call cap | 0% |
| Cash-outs                                   | 0.512   |
| Busts after a right call in the run         | 1.463   |
| Busts before any right call                 | 0.642   |
| Routine calls                               | 9.121   |
| Banked points | 349.244 |

The rule player cashes out every big pot, so those two rows match. Over the
cap, the per-task cap of 8 calls sends the later decisive turns to the rule
pick; at 10 calls no deck of the 1,000 goes over it, where a 51-card deck was
over it in 41.4% of them. These figures follow the rule player's choices: an
LLM that lets a big pot ride changes which later turns are decisive, so a deck
with the LLM can differ.

## The panel's controls

Turn on **Live game** in the Director panel (off by default) and pick the game:
Minesweeper by default, with a difficulty (intermediate by default), or High-Low.
**Start board** or **Start deck** and **Cancel** run a task by hand.

**Start deck** is off, with a hint beside it, while a running
show is in its game segment, since the segment starts the decks itself and a
manual one would bypass the fit and the round count; Cancel stays on, and
**Start board** stays on. With **Live game** off or the
game not running, Start runs the default plan; with it on and connected, Start
runs that game's show plan, whose long game segment starts the game's tasks by
itself (see [The control plane](./game-protocol.md#the-control-plane)). A game already in play when the show starts decides
over the pick, and the select then follows it: a page reloaded mid-deck shows
Minesweeper in the select, but the server replays the live deck's frame, so the
show runs High-Low's plan. The page shows that deck but does not track it, so
autoplay does not count it as a round or cancel it at the segment's end.

The Game select is locked while a Start or Cancel is
in flight or a task this page started is live, while a show is starting, and
while a show on a game's plan runs or stops. A task started from elsewhere
(another page, or a direct request to the game) locks nothing and is not
covered by that.

## The affect map

The game sends a semantic label (`happy`, `sad`, `nervous`,
`relieved`) and `AFFECT_MAP` in `src/character.ts` maps it to a
face, and a big moment to a motion too (a win's laugh bounces, a boom droops),
through `charivo.setAffectMap()`. The guess's face-only reflex and its
announcement are `nervous`, and a guess that comes up safe is `relieved`. A big
cascade from a certain move is `happy`, and now that its line is gated it is
`high` too, so it shows the laugh and its bounce rather than the smile. High-Low
sends the same four labels: a decisive turn's reflex and its announcement are
`nervous`, and a decisive call that comes up right is `relieved`; a cash-out is
`happy` and `high`, so it laughs and bounces; a bust that loses a right call is
`sad`, which droops; the deck's end line is `sad` after a bust, and otherwise
`happy` when anything is banked. Its other routine lines carry no hint. The map
also names `surprised` and `angry`, which neither game sends. The game never
names an expression id and never sends `avatar:*`. An unmapped label resolves to
nothing and only the line is queued.

## The scripted fallback

The scripted game events emit only while their
toggle is on and the live game is not connected. Going offline clears the live
state first. A show started with the live game connected runs a game's plan,
Minesweeper's or High-Low's, so the fallback stays silent for that whole show
even if the game drops.

## Checked live

The automated tests fake the network and the clock. Of the live behavior, this
much has been checked:

- **How she talks about the game** (`src/app/lib/narration.live.test.ts`, on
  `gpt-5.6-terra`). On 2026-12-02, 5 of 5 replies to Minesweeper events were in
  the first person and named no cell the event did not name; this predates the
  skill setting and the current guess wording. On 2026-12-07 the High-Low cases
  passed (announcing the game, a later round, a cash-out, the end of play), except
  that no later-round reply said there was time left for one. On 2026-12-13 every
  case passed again, with the persona and the announcing cue rewritten that day,
  and all three announcements said how the game is played.
- **High-Low in a show**, watched on 2026-12-07 with turn-taking and short lines,
  when a segment still played one 24-call deck, and again on 2026-12-08 (by
  recollection), after rounds were added. The second show's notes cover only her
  repeated openers.
- **A whole High-Low show**, read from its log and recordings rather than
  watched, on 2026-12-13 (`gpt-5.6-terra`, the local voice): three rounds, 49
  lines, none failed, about 83,000 tokens with the game's own calls. She opened
  the later decks as round two and round three. The last deck ended about 85 s
  before the goodbye, and with no chat left she filled the time with four idle
  lines about the game. 10 of the 49 lines began with "Ooh". She
  announced the game without saying how it is played, and dodged when asked
  whether she was an AI; the persona and the cue were rewritten after this show,
  and no whole High-Low show has been run since.

Nothing is recorded about how the rest note and the held floor came across, and
the waits have not been measured against real lines in either game.
