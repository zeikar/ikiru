# Game protocol

What travels between the show and the [game](./game.md), on one loopback port
(`127.0.0.1:3003`): a WebSocket data plane for events, and an A2A-shaped HTTP
control plane for tasks. The parsers are in `src/game/protocol.ts` and
`src/game/a2a.ts`.

## The data plane

The browser opens
`ws://127.0.0.1:3003/events` directly (loopback, not relayed: Next's App Router
cannot accept a WebSocket upgrade without a custom server, which would replace
`next dev` / `next start`). One JSON object per text frame. The game sends
two messages and one view frame type per game:

| Message   | Fields                                                                      | Limits                                                                                                                                                                                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `context` | `type`, `key`, `text`                                                       | `key` is `state`, the one key the game has; sent after a move and coalesced to one per 3 s                                                                                                                                                                                                                                     |
| `notify`  | `type`, `id`, `sentAt`, `urgency`, `ttlMs`, `text`, `affectHint?`, `speak?` | `id` 1 to 64 of `[A-Za-z0-9._:-]`, for correlation only; `sentAt` is the game's clock at emission (epoch ms); `urgency` is `low` / `normal` / `high`; `ttlMs` is an integer from 1,000 to 60,000; `affectHint` matches `^[a-z][a-z-]{0,23}$`; `speak`, when present, is `false` (face only, no line) and needs an `affectHint` |
| `board`   | `type`, `rev`, `cols`, `rows`, `mines`, `cells`, `status`, `pending?`       | `cols` and `rows` 1 to 30; `cells` is `cols` x `rows` characters of `.` `F` `*` `0`-`8`, with every mine `F` on a won board; `status` is `playing`, `won`, `lost` or `canceled`; `pending` is a cell label on the board such as `D4`                                                                                           |
| `hilo` | `type`, `rev`, `status`, `run`, `left`, `calls`, `card`, `higher`, `lower`, `ifHigher`, `ifLower`, `rungs`, `banked`, `trail`, `pending?`, `drawn?`, `outcome?` | `rev` is a non-negative integer, the deck's revision (the game never lets it go down within a deck, though the parser does not check that); `status` is `playing`, `over` or `canceled`; `run` counts from 1; `left` is 0 to 51, and `higher` and `lower` (cards left above and below `card`) add up to at most `left`, the rest being pushes; `calls` is the calls still to make, 0 to `left`, since a deck makes 10 calls and turns 11 of its 52 cards, the face-up card and 10 draws; `card`, `drawn` and each `trail` card are a rank of `23456789TJQKA` and a suit of `SHDC`; `ifHigher` and `ifLower` are 0 to 999,999,999, 0 when that side has no card; `rungs` holds at most 51 integers 0 to 999,999,999; `banked` is at most 51 x 999,999,999; `trail` holds at most 51 cards; `pending` is `higher` or `lower`; `outcome` is `correct`, `push`, `bust` or `banked`; `drawn` needs `pending` and an `outcome`, a call's outcome needs `drawn`, and `banked` has neither `pending` nor `drawn` |

A view frame (`board` or `hilo`) is not a `GameMessage`: it is sent on every
change, and the last one again to a socket that connects mid-game, and the app
routes it to the game's view only, past the feed, the adapter and the activity
log. The view draws the board or the High-Low table by the frame's type. `text`
in `context` and `notify` is flattened to one line and must be 1 to 180 code
points, so the longest text, fully escaped by the event projection, fits one
history slot. Every frame is validated by the same parser before the game sends
it, so a bad text is dropped at the source and logged by field name only. A
frame over 4,096 characters, invalid JSON, an unknown `type`, or a field out of
range is rejected on the show's side and shown in the panel. The game sends only
to sockets connected at that moment. A cancel after a task's first frame sends
its view frame as `canceled` and one more `state` saying the board (or deck) was
canceled and none is running; one before it, while the opening waits for the
last task's end line, sends nothing.

### The `hilo` frames

High-Low sends three kinds of `hilo` frame, and each can be drawn from itself
alone:

- **A turn frame** has no `outcome`: the face-up card, its odds, the calls left,
  and the live run's `rungs` and `trail`, with `pending` once the call is made.
- **A reveal frame** (`correct`, `push` or `bust`) is the call as it was made,
  plus what it settled. `card` is the card called against, never the one
  turned, and `drawn` is the card turned. `run`, `trail`, `left`, `calls`,
  `higher`, `lower`, `ifHigher` and `ifLower` are what the call faced, and `pending` is
  the call. `rungs` is the settled run: with its new rung after a right call,
  unchanged after a push, and the lost run's rungs after a bust. `banked` is
  the total after it, which on the deck's last call includes a run banked as
  it stands; that frame's `status` is `over`.
- **A banked frame** repeats the turn frame it follows (its `calls` too), with
  `outcome: "banked"`, the banked run's `rungs` and the new `banked` total.

After a reveal, the next turn frame shows the turned card as `card` with its own
odds; after a cash-out it shows the same face-up card. After a bust or a
cash-out it is the next `run` with no `rungs` and no `trail`. The panel reads
each kind for what it is, and shows the calls left ("14 calls left") beside the
cards. Only a turn frame with `status: "playing"` is live:
only there is a cash-out value offered (once the run has a rung), and `ifHigher`
and `ifLower` shown as the next rung. On a reveal frame the odds are labelled as
the ones the call faced, the cards left are `left - 1` and the calls left
`calls - 1`, and `rungs` say what the run made or lost. A reveal, banked, `over` or `canceled` frame offers no
cash-out and shows no next rung.

### What the show sends back

The show answers on the same socket with three frames, the only ones the game
takes from it, so the game can wait for a line it asked for and for a quiet
floor:

| Message | Fields                | Limits                                                                                                                                                                                          |
| ------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `show`  | `type`, `running`     | `running` is a boolean: this page is running a show, or stopped. Sent when the page's Director starts or leaves `running`, and again on every reconnect while it runs                           |
| `line`  | `type`, `id`, `state` | `id` is the id of the notify the line was made for, in the same form; `state` is `started` or `over`. Sent only while connected: a report over a dead socket has no one to tell, and is dropped |
| `floor` | `type`, `busy`        | `busy` is a boolean: any line of the show, the game's or not, is in flight or queued in the Director. Sent when that changes, and on a reconnect while busy; a show starts with a free floor |

A show frame is at most 128 characters (`SHOW_MAX_FRAME_CHARS`). The owner
rules:

- The first socket that declared a running show is the owner.
- The game records the owner with each spoken notify it sends and takes `line`
  reports for that notify from that socket only. A notify sent with no owner is
  not followed. Only the owner's `floor` reports count, and a game that waits
  for a quiet floor reads the owner's last one.
- When the owner reports `running: false` or its socket closes, its waits end at
  once, its lines are forgotten and its floor is free. The next socket that declared a show owns
  the lines sent from then on.
- A page with no running show sends none of these, so it neither creates nor
  ends a wait.
- A binary frame, a frame the parser rejects, or a report for an id the game is
  not following is ignored without a log line, so no page can fill the game's
  log.

The game's view, the board or the High-Low table, sits beside the stage from the
`xl` breakpoint up and below it on narrower screens.

### What each message becomes

In `src/adapters/charivo-game-source.ts`, a `ShowEventSource`:

- `notify`: first a reflex, then a line. The adapter calls `body.react()` (priority
  `reflex`, held 4,000 ms or the time left to the deadline if shorter, expression
  from the affect hint, intensity from the urgency, and the map entry's motion
  if it has one), then emits an agent event that the Director queues, paces,
  ignores or drops like any other. The reflex holds over the line she is
  speaking, at the highest claim priority: a live show at 1,500 ms let it fade
  almost unseen. It shows even when the Director ignores the event; it never
  takes the floor and makes no LLM request. With `speak: false` the adapter stops after the reflex
  and emits no event, so the game can ask for a reaction without a line.
- `context`: a silent `brain.submit` with `respond: "silent"` and
  `history: { replaceKey: "game:state" }`. It replaces the previous state in
  history and never becomes a line.
- The rest note: when no further High-Low round fits the segment, the app
  writes one `state` of its own through the game feed (`restNote` in
  `src/app/lib/games.ts`), saying play is finished for now and the stream goes
  on, so a reply is neither a promise of another round nor a goodbye. It is
  written only after a frame of the show's game (a finished Minesweeper board in
  a High-Low show gets none), right behind the game's own final `state` for the deck, in the same
  call, so the game's state can never land after it and it is in place before
  the deck's end line is answered. A start the follower expected to fit can
  still be refused when it is sent, and then the note is written. While the game rests, the note
  is written again every 60 s while the feed is connected, since the history
  window keeps only the last messages and viewers' answers could push it out
  before the segment ends; offline, it is not written over the offline note. It
  is written only after a deck autoplay played this visit, since it counts that
  one as a round. A deck started from elsewhere replaces it with its own state
  (the panel's Start deck is off in the segment), and a deck canceled as the segment ends gets none and keeps the
  game's cancel state.
- The feed going offline (a dropped socket, or the toggle): if this show wrote a
  game state, that history slot is replaced with one silent note that the feed
  is offline, so later lines are not prompted with a game that is no longer
  reported.

### Line reports

A line's start and end go back to the game through `src/app/lib/line-reports.ts`.
Just before it emits an event, the adapter hands it over with the notify's id
(the `onEvent` option). The Director logs that same object in its `decision`
entry, so the reports find the line it became and follow it by its id. They
read only what the Director already logs through its `subscribe`, so the
Director decides every line exactly as it did before.

| Director log                                                       | Report sent to the game                              |
| ------------------------------------------------------------------ | ---------------------------------------------------- |
| `line-start`                                                       | `line` `started`                                     |
| `line-end`, any status: spoken, cut or failed                      | `line` `over`                                        |
| `line-dropped` in the queue, `stale` or `superseded`               | `line` `over`                                        |
| `decision` with `ignore`, any reason                               | `line` `over`                                        |
| the snapshot's `inFlight` or queue goes from empty to taken or back, whatever the line's source | `floor` `busy: true` or `false`, on change only |
| the snapshot status leaves `running` (the show ends or is stopped) | `show` `running: false`, which ends the page's waits and frees its floor |

### The deadline

A notification expires at `sentAt + ttlMs`, never later than
`now + ttlMs`. Past it, the adapter drops the message: no reflex, no line. The
reflex hold is limited to the time left. The event carries the deadline as
`expiresAt`; the Director checks it again (an event past it, or one whose deadline falls
before the pacing rules allow any line to start, is ignored as `expired`,
before it can interrupt idle speech) and the queued line keeps it, so a
line that waits too long is dropped as stale. Both processes run on one machine,
so `sentAt` and the browser's clock are the same clock.

## The control plane

The show reads
`GET /.well-known/agent-card.json`, then calls `POST /a2a` with `SendMessage`,
`GetTask` and `CancelTask`. The Agent Card is named "Minesweeper and High-Low"
and lists one skill per game, `play-board` and `play-high-low`. The message's
text picks the game, and the message must carry exactly one data part, that
game's style:

- `start board <difficulty>`, where the difficulty is `beginner` or
  `intermediate`, with a play style: `digest` (at most 200 characters),
  `riskMargin` (0 to 0.15), `hesitationMs` (an integer from 2,000 to 3,000),
  `flagMines`, `opening` (`corner` or `center`) and `skill` (`novice`, `casual`
  or `expert`). The character's is `PLAY_STYLE`.
- `start high-low`, or `start high-low round <n>` with `n` from 1 to 99 (1
  when omitted), with a High-Low style: `digest` (at most 200 characters),
  `hesitationMs` (an integer from 2,000 to 3,000), `closeMargin` (0 to 0.3) and
  `bigPot` (an integer of at least 100) and `talkEvery` (an integer of at least
  1, 3 when omitted: how often a routine card gets a line, 1 being every card).
  The character's is `HIGH_LOW_STYLE`, with a `talkEvery` of 3 as bundled; the deck's call
  count is sized for that value. A round past the first says the sender has time
  for another deck: the deck's opening line repeats that claim and the round,
  and the game never checks it. Autoplay sends one only when the fit found room,
  and the panel's Start sends none.

Both of the character's styles are in `src/character.ts`, and the game keeps no
copy. A missing, second or malformed data part, or an unknown command, is
`TASK_STATE_REJECTED` with a reason; an unknown command's names both commands.
A start while any task runs is rejected too, whichever game either is, with a
reason that names the running task ("A deck is already running. Cancel it
first.").

One task is one board or one deck. A board's win and loss both end
`TASK_STATE_COMPLETED`, with the outcome in the artifact `board-result`: a text
line and a data part with `outcome`, `durationMs`, `guesses`, `llmCalls` and
`playerTokens`. A deck ends `TASK_STATE_COMPLETED` ("Deck over") when its last
card is turned, with the artifact `high-low-result`: a text line and a data
part with `banked`, `runs`, `busts`, `cashOuts`, `durationMs`, `llmCalls` and
`playerTokens`. There is no `FAILED` state. A cancel ends `TASK_STATE_CANCELED`
("Board canceled", "Deck canceled"), and so does a game fault ("Board stopped
on a game fault", and the same for a deck; the error itself is never logged).
A task's result also reaches the character as the game's own final `notify`;
the task's artifact reaches the panel.

The operator can start and cancel a task of the picked game from the panel.
During a show on a game's plan, the show also starts that game's tasks itself
while it is in the game's segment. The first always starts, however late in
the segment; each next one starts 17 s after the last one's final frame (not after the
app's up-to-1.5 s later sighting of it), while the game's fit is left of the
segment (190 s for High-Low, sent as the segment's next round),
counted from the Director's own segment start and checked when the start is
sent, so a start never goes out with less than the fit left. Nothing starts once the segment's
time is up, a rejected start is retried 17 s later as the same round, and
Minesweeper, which has no fit, repeats boards to the segment's end. When
the show leaves that segment, by its end or by Stop, it cancels the task
running then. A task started from the panel outside the segment is not
canceled: it keeps running after Stop until it ends or you press **Cancel**.

### A2A-shaped, not conformant

The game follows the v1.0 shape for what it
needs: the `A2A-Version: 1.0` header, `TASK_STATE_*` states,
`ROLE_USER` / `ROLE_AGENT`, text and data parts, and error codes -32001 (task not found)
and -32002 (not cancelable). Known deviations: no streaming (the card says
`streaming: false`, so the show polls `GetTask` for progress), `SendMessage`
always returns at once, and there is no SDK. The official SDK exists
(`@a2a-js/sdk@1.3.0`, repo `a2aproject/a2a-js`, implements spec v1.0.0; checked
on the npm registry and its README on 2026-11-29) and is not used: its server
integration needs `express` as a peer, the package is 4.5 MB unpacked, and its
README does not state browser support for the client.

## Safety

The process binds `127.0.0.1` only and accepts a request only when
`Origin` is absent or is `http://127.0.0.1:3002` or `http://localhost:3002`, the
rule `/api/chat` uses. The process holds a key
(`OPENAI_API_KEY`, read only in `src/game/main.ts`). An absent `Origin` is
accepted, so any local process can start tasks; that is why LLM calls are capped
at 8 per task and 60 per process, one budget that both games share. The key and
provider error bodies never reach a frame, a task's text or a log: a failed call
logs a fixed message and the numeric HTTP status, and the chat route turns the
OpenAI SDK's own logging off (`OPENAI_LOG`). Without the key the game runs
rule-only. The same `Origin` rule admits a local process to `/events`, so one
that declares a show before the page does becomes the owner under the data
plane's owner rules: it can end the game's waits early or stall each one up to
the timeouts, and nothing more.

## Budget

The player's token usage is logged and summed into either artifact's
`playerTokens`; one live Minesweeper call on 2026-12-02 measured 297 tokens (272
prompt and 25 completion) in about 2.8 s. The talker, the classifier and the
LLM viewers share the chat route, which logs each request's tokens and a running
total for all of them together. The total restarts with the server, and with a dev reload of the
route. A request that times out or gets no answer is not counted even if it is
billed, so the provider's dashboard stays the authority. The daily allowance on
the key is unconfirmed.
