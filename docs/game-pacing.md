# Game pacing

How the [game](./game.md) and the voice take turns: which lines the game waits
for, for how long, and how High-Low's rounds fit the show's segment.

## The floor

The floor is the right to speak, held by the line the character is
saying, whoever asked for it: a game line, a viewer's answer, idle talk. A
waited line is a game line the game waits for, holding play until the show
reports that line over. The show reports each line's start and end, and, for
High-Low, whether any line holds the floor or waits for it in the Director's
queue (see
[what the show sends back](./game-protocol.md#what-the-show-sends-back)). The two
games wait differently: Minesweeper at a few decisive moments, High-Low for
every line.

## Minesweeper: gated lines

In Minesweeper, three kinds of line are gated, marked with `gate` by
`salience.ts`: the guess announcement, the line naming a cascade of 15 cells or
more, and a board's end line (boom or win). One line per move names a cascade:
a guess's result already does, and a certain move or an opening that also
crosses the near-win threshold gets one line saying both. Minesweeper's certain
moves never wait, so routine play goes on while she talks. Its gated lines
follow one rule:

- They are `high`, so they cut idle filler. A `high` game line also cuts the
  game's own line in flight, which is why a guess first waits for the line she
  is speaking.
- Their `ttlMs` is `GATED_TTL_MS`, so one starts while the game still waits for
  it, or never.
- The outbox sends one at once, whatever the spoken gap says, and drops a held
  routine line as old news, so no wait includes gap time. A gated line still
  counts toward the spoken gap, which keeps the routine line after it clear of
  the previous one.

| Moment                                            | Waits on                                                                        | A silent show     | Longest                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------- | -------------------------------------- |
| Guess, before the reflex                          | the game line she is speaking when the turn begins, routine commentary included | 0                 | 17 s from that line's `started` report |
| Guess, before the click                           | the announcement                                                                | 12 s              | 29 s                                   |
| Cascade of 15 cells or more, before the next move | the line naming the cascade                                                     | 12 s              | 29 s                                   |
| Next board or deck, before its first frame | the last finished task's end line, of either game | 12 s from the end, 20 s after a deck | 29 s from the end, until over after a deck (the end line is waited for until the show reports it over) |

The cascade pause follows the cascade's wait. An end line's wait is one of two
that outlive a task: a cancel ends the canceled task's other waits and keeps it,
so the next task's opening still waits for it, whichever game it is. The other
is a High-Low line still being spoken (see below).

## High-Low: every line

A deck turns one card a turn, and the next
turn begins only once the line about the last one is over (or was never
started, or can no longer be). One game line is outstanding at a time, so no
game line cuts another, and no card turns while any line is being spoken or
waits in the Director's queue. How much she says is a knob of the style, `talkEvery`, and which lines are urgent is
separate from which are waited for.

### Which cards get a line

Always spoken, and waited for: the deck's first line,
a decisive call's announcement and its result, a cash-out, every bust,
and the deck's end. A routine
card, a routine turn that comes up right or pushes, gets its line only when it
is the `talkEvery`-th routine card since the deck's last line of any kind. The bundled character's
`talkEvery` is 3, so two cards in a row turn silently and the third is spoken
about; with 1, every card has a line. A style that omits the field gets 3, so a
`start high-low` request written to the documented schema still starts. The
deck's last call always has its end line.

### The deck's opening line

It has two wordings, picked by the round in the
start request: round 1's for a plain `start high-low`, which the panel's Start
and the segment's first deck send (the panel's Start deck is off while the
show is in its game segment), and a later round's when autoplay starts the
segment's next deck. Round 1's names the face-up card and the calls to make ("You
started a new deck on the seven of hearts, with 10 calls to make."). A later
round's names no fact of the deck, since the `state` sent just before it has
the card, and says only that she goes on ("You still have time for one more
round of High-Low, so you started round 2."); that claim is the sender's, and
the game never measures the show. Either is `high`, so a viewer's message that
arrives just after it is answered after it, offered on a quiet floor as the deck
shows, and waited for before the first turn.

### Which lines are urgent

Every line the game always sends is `high`: the
deck's first line, the announcement, the result of the call it announced,
whatever that turns up, a cash-out, every bust, and the deck's end. Only a
routine right call and a routine push keep `low`. Every High-Low line is sent
on a quiet floor, so none cuts a line in flight, and `high` puts none ahead of a
viewer's message already waiting, since none is sent then. It keeps the line's
place against a message that arrives after it: answered first, that message
would leave the line to go stale in the queue, as an opener and an empty bust
did when they were `low`. Making the routine lines `high` would put a line on
most turns ahead of chat for the whole deck. Every High-Low line has
`WAITED_TTL_MS` (18 s), above the Director's 14 s failure backoff, so a line
sent just after a failed one is not refused as expired, and the outbox sends it
at once, whatever the spoken gap says.

### A card turns only on a quiet floor

The game process sees only its own lines,
and a viewer's answer can start between two silent cards. So the show reports
whether any line holds the floor or waits for it in the Director's queue, and a
quiet floor is one with neither. A queued line counts because a viewer's
message waits out the Director's 9 s line interval with no line in flight: a
game line sent then was spoken after it, or ran out its TTL behind it. The cost
is that the deck holds until the queue is empty, so a chat that never pauses
holds the deck, and can get its last deck canceled at the segment's end. The
match waits for a free floor as the last thing before every call's reveal,
after the pending highlight, so a line that starts during the highlight still
holds the card. A decisive call's
announcement and a cash-out wait for a quiet floor too, since their `high`
lines would cut the line in flight. Viewers' answers fill the gaps between her
game lines. Idle talk waits 8 s after a line ends (`idleAfterMs`), longer than
a silent card's 2.2 s, so the silent cards are silent: in the simulation
she speaks 48% of a deck at `talkEvery` 3 against 65% at 1. With idle talk at
3 s, on 24-call decks, it filled them, 8.6 idle lines a deck, and she spoke
69%. With no show, nothing waits. Minesweeper does not read the floor.

| Moment | Waits on | A silent show | Longest |
| --- | --- | --- | --- |
| The deck's first line, before it is offered | a quiet floor: round 1 opens behind the segment's cue, a later round behind whatever holds the floor 17 s after the last deck's end, often a viewer's answer, and its line would run out its TTL in the queue | 0 | until the floor frees |
| Every turn, before the move cadence | the last game line sent, of any kind | 20 s | until the show reports it over |
| A decisive call's announcement, before it is offered | a quiet floor | 0 | until the floor frees |
| A decisive call's card | the announcement, then a quiet floor | 20 s | until the line is over |
| A cash-out, before its frame and line | a quiet floor | 0 | until the floor frees |
| Every call's card | a quiet floor, whoever holds it | 0 | until the floor frees |
| The next task's first frame | the last end line, and a line a canceled deck left being spoken | 20 s from the end | until over |

A cash-out turns no card, so it has no announcement to wait for; it waits for a
quiet floor after the hold, and its line holds the next turn. A cash-out and a bust of a right call end a
run, and the next run's first frame would otherwise replace the banked or bust
picture under the line, which the next turn's wait for it prevents.

## When a wait ends

A wait ends when the show reports `over`, or at the bounds in `OutboxTiming`
(values under [Timing](#timing)): the line start wait (`lineStartMs`) until `started`
arrives, then, for Minesweeper's lines, the line speak wait (`lineSpeakMs`),
taken once, since a second `started` does not extend it. The 29 s in
[Minesweeper's table](#minesweeper-gated-lines) is the two added. The start wait is what a silent show costs each wait, and it sits 2 s
above the gated TTL, so a line the show can still start is always waited for.
The speak wait is above the longest line Minesweeper's simulation models
(16.6 s). Both are an escape hatch, not pacing: when one fires the game moves
on, and she may still be speaking. With no show (no socket, or only pages with
no running show) the game follows no line and every wait ends at once, so moves
and view frames keep the timing below.

High-Low keeps the start wait, 2 s above its own 18 s TTL (20 s; the TTL
clears the Director's 14 s failure backoff, which would refuse a line sent just
after a failed one as expired), and has no speak wait. The speak wait runs from
the Director's `line-start`, which comes before the reply, the classification
and the audio, so a slow but healthy line could outlast it and be cut by the
next `high` line. A line that never reports over, then, holds the deck until the
show stops, its socket closes or the task is canceled, which the segment's end
does; the cost is a deck that stalls until then, not a line cut.

### Edge cases

- **Skipped.** A waited line that cannot start within its TTL, because a
  viewer's answer, a cue or the 15 s interrupt cooldown holds the floor, is
  dropped as stale (or refused as `expired` when the Director can tell on
  arrival), and its wait ends then. It is never spoken after play has moved on.
  In High-Low the card turns without it. With the floor counting queued lines
  and an announced call's result `high`, no High-Low line was left unspoken in
  the simulation; live, one can still expire behind a cue, the interrupt
  cooldown or a floor report that arrives late. An expired line still in the
  Director's queue can also be logged `superseded` when the game's next `high`
  line arrives, though it could no longer be spoken.
- **A wait ended early**, by a cancel or by the owner's socket closing: a line
  the show already has can still start until its TTL is up. A canceled deck's
  line still outstanding keeps holding: the next task's opening waits for it as
  it waits for an end line, since the Director may still be speaking it.
- **Routine lines (Minesweeper).** For the first wait of a guess, the outbox
  also follows each routine line it sends on the current task, with no timer
  until it starts. A `started` report marks it as being spoken until its `over`,
  or for the speak wait. A routine line that starts after the turn begins does
  not hold it: it is older news, which the announcement overtakes like any
  `high` game line. High-Low has no such lines: each of its lines is waited for.
- **A hung line.** `started` is the Director's `line-start`, which comes before
  the reply, so a Minesweeper line whose reply or audio hangs holds the game for
  the whole speak wait from that report, and a High-Low line holds the deck
  until the show stops, as above. A failure the Director sees (a provider
  error, a failed voice, a withheld reply) reports `over` at once.

## Timing

The pacing sits in `outbox.ts` (`DEFAULT_OUTBOX_TIMING`) and the
TTLs in `lines.ts`, beside the Director's own pacing. The show's agent cooldown
is 750 ms, so it only stops a burst; each game paces itself (Minesweeper by the
spoken gap, High-Low by waiting for each line). A gated line that cannot get
the floor in time still expires, as [Edge cases](#edge-cases) describes:

| Constant          | Value             | Why                                                |
| ----------------- | ----------------- | -------------------------------------------------- |
| Move cadence | 1,200 ms | Between certain moves, and before each High-Low turn |
| Cascade pause | +2,000 ms | After a cascade of 15 cells or more; High-Low turns one card a turn and never uses it |
| Guess hold | 2,000 to 3,000 ms | The style's hesitation, before a guess's click or a decisive call's card turns |
| Pending highlight | at least 1,000 ms | Always seen before the reveal                      |
| Spoken gap        | 11,000 ms         | Minesweeper's routine pacing: its routine line waits this long after the last spoken notify; while the gap is closed the game keeps only the best routine line, and sends that one when it opens. High-Low does not use it |
| Line start wait   | up to 12,000 ms   | A gated line's wait until `started`; a waited line's is its TTL plus 2,000 ms (20,000 ms) |
| Line speak wait   | up to 17,000 ms   | After `started`, until `over`; Minesweeper only    |
| Reflex gap        | 4,000 ms          | Between face-only notifies                         |
| `state` gap       | 3,000 ms          | Latest state wins                                  |
| Spoken `ttlMs`    | 20,000 ms         | A late Minesweeper routine result is dropped, not spoken stale |
| Gated `ttlMs`     | 10,000 ms         | A line Minesweeper waits for, below the line start wait |
| Waited `ttlMs`    | 18,000 ms         | A High-Low line, above the Director's failure backoff and below its start wait |
| Next task | 17,000 ms | The show's wait after a board or a deck ends |

A task's end line is never held: it goes out with the final move, and the next
task's opening waits for it. The next-task wait (`NEXT_BOARD_DELAY_MS`, in the
app) is above the spoken gap, so the next task's own opening line is not held
behind the end line. One outbox serves the whole process, so its gaps carry
across tasks and games, and a routine line still held when the next task starts
is dropped. A task's `durationMs` counts from its start, so it includes the
waits, the previous task's end line among them.

## A High-Low turn

The last line sent is over (or dead, or none was sent),
then the move cadence, and the turn begins. A routine turn's frame already
carries the pending call; the pending minimum (1,000 ms) later, once the floor
is quiet, the reveal frame follows, and the card's line, if it has one, goes out
with it. A decisive turn's frame has no call yet; then the face-only reflex and
the decision; then either the pending frame and the announcement, with the
reveal after the later of the hold (the style's `hesitationMs` inside the 2 to 3
s bounds) and the decision plus the pending minimum, then the announcement's
end, then a quiet floor, the announcement itself going out once the floor is
quiet; or, for a cash-out, the banked frame and its line after the hold and a
quiet floor. A turn with a show takes the later of the Director's 9 s line
interval and the line plus 2.2 s (the cadence and the pending minimum) when it
is spoken, and 2.2 s on a quiet floor when it is silent, else until the floor
frees. With no show each line goes out with its reveal and nothing waits.

A known limit: the floor report takes the socket's one-way delay to reach the
game, about a millisecond on loopback, so a line that starts just as the card
turns does not hold it, and a card can rarely turn just as a viewer's answer
begins. No per-reveal handshake closes that.

## The simulations

Two tests play a game through the real game brain, game source, line reports and
Director, with the show's config, on a virtual clock (`floor-gating.harness.ts`).
The tests hold the exact figures; this is what they pin.

`src/app/lib/guess-timing.simulation.test.ts` plays intermediate Minesweeper
boards:

- a gated line never starts after the frame it gates, and a started one is over
  before that frame lands
- no guess begins while a game line she started earlier is still being spoken
- no game line is refused or expired

It has no chat: live, a gated line can still lose the floor to a viewer's answer,
a cue or the interrupt cooldown, and be skipped.

`src/app/lib/high-low-timing.simulation.test.ts` plays whole High-Low segments
with the scripted viewers on, once with the rule player and once with a stand-in
for the LLM player at its slowest:

- no card turns before the last game line is over or dead, or inside any line,
  the game's or not
- every game line the Director started ends completed, and none is dropped while
  it could still be spoken
- the segment's cue is the first line started in it, and every deck has exactly
  one opening line, spoken before its first card turns

Its line lengths are an estimate: 2.7 s to the first audio, 2 s more for a line
the classifier reads, then 3 to 8 s of speech. A slow model adds 3 s of speech to
every line.

## Rounds and the segment fit

`HIGH_LOW_CALLS` is 10, and High-Low's `nextTaskFitMs` (`src/app/lib/games.ts`)
is 190,000 ms: after the segment's first deck, the next one starts only while at
least 190 s of the segment is left. That is the 90th percentile of a deck's
length (182.6 s) on the slow line model with the slowest player, rounded up.

It is a rule for starting a deck, not a bound on its length. Over 200 simulated
shows on the slow model, no deck was canceled by the segment's end, but the
closest ended 6.8 s before it, so live a last deck can still be canceled now and
then. Each show finished two to four decks, and the dead time after the last one
stayed under the fit plus the 17 s next-task wait.

Those shows had the six scripted viewers. The [LLM
viewers](./chat-and-voice.md#the-mock-viewers) chat about four times as much, and no card
turns while she answers, so decks run longer. In 40 simulated shows each
(2026-12-13, the rule player, a throwaway run), the deck median went from 96 to
141 s on short lines and from 119 to 232 s on the slow model, where 6 of 40 shows
had their last deck cut off by the segment's end. The fit was left as it is.
