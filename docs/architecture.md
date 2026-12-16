# Architecture

How the show decides when to speak, and what happens to a line once it does.

## The layers

The code is in layers with import rules, so the Director can be lifted
into another app:

| Layer                   | Path            | May import                                                                                                                                                                                         |
| ----------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Director (portable)     | `src/director/` | its own files only (tests also `vitest`, `node:*`)                                                                                                                                                 |
| Game (Node process) | `src/game/` | `ws`, `node:*` and global `fetch`; no `openai` SDK. `a2a.ts`, `play-style.ts`, `rng.ts` and `high-low/style.ts` import nothing, `minesweeper/board.ts` imports only `rng.ts`, `protocol.ts` only `board.ts`, `lines.ts` only `protocol.ts`, and `high-low/deck.ts` only `protocol.ts` and `rng.ts`, so the browser can import them. No file under `high-low/` imports a file under `minesweeper/` or Minesweeper's `match.ts`, `salience.ts`, `llm-player.ts` or `play-style.ts` |
| Charivo cascade adapter | `src/adapters/` | `@charivo/core` (types), `../director`, `../game` (types)                                                                                                                                          |
| App                     | `src/app/`      | Next.js, React, `@charivo/*`, the layers above                                                                                                                                                     |

`src/director/boundary.test.ts` enforces the Director's rule only; the other
rows are convention. The Director uses the global
`setTimeout` and `Date.now` and nothing from the DOM, React, or Charivo.

## Two contracts

Both are defined in `src/director/types.ts`:

- `CharacterPort`: `speak(input)` takes the line's typed input (`LineInput`, the
  shape of a brain input) and settles when the line is over, with a status of
  `"completed"`, `"cancelled"` or `"failed"`; `interrupt()` resolves once the
  audio has stopped and rejects if it could not be stopped.
- `ShowEventSource`: `start(emit)` and `stop()`. A source calls `emit(event)`
  whenever it has something. It carries no transport types.

## The four inputs

Two kinds are passed in as `sources`, typed so they
can emit only `chat` and `agent` events: the chat box (`createPushSource()`) and
the mock viewers, scripted or LLM-written
(see [Chat and voice](./chat-and-voice.md#the-mock-viewers)), emit chat, and the scripted game events and the live game
source (`createCharivoGameSource`, see [The game](./game.md)) emit
agent events. Two are created
by the Director itself and emit internal events: the idle timer (`idle`, 8 s after
a drain finds nothing to say) and the segment scheduler (`segment`, at each
segment start). The Director starts every source on `start()` and stops each one
once when the show ends.

## The head and the body

The talker, the cascade brain over
Charivo's LLM manager, has no tools and writes only the line. The character's persona
asks for about one short spoken sentence, a dozen words or so, and for a game
event a quick line of her own about the move, in the first person, a few words
up to one short sentence, never praise or a verdict on the move as if someone
else had made it. She opens each line differently: a live show on 2026-12-08
had 19 of 28 lines start with "I just", the persona then asking for "what she
just did", likely copied from her own earlier lines in the history window. The
High-Low segment's cue asks her only to announce the game and how it is played, with no card talk: the deck's first `state` can already be
in history when the cue is answered, and an earlier cue that asked how the game was
going got a card line. The brain's
`review` then asks `@charivo/avatar`'s classifier for the line's expression and
motion with a second LLM call, and returns them with the voice style that goes
with the expression: the face and the motion show as the line is sent to the
voice, which says it in the matching style (`src/app/lib/line-reaction.ts`). The
line waits for that call. In two shows on `gpt-5.6-terra` (2026-12-03) it took a
median 1.6 s (1.2 to 2.0 s, 22 calls), one more call passed the 2.5 s limit, and the
reply before it took a median 2.2 s (17 calls). On `gemini-3.5-flash-lite` 12 lines
outside a show took 0.6 to 0.8 s each. The classifier sees only the line: in those 12,
run on both models, both read "2 plus 2 is 4, Mika!" as excited. A call that
fails or passes the limit is logged, and the line goes out in the character's own style
with no new face. The classifier is a second remote LLM client to the same
route, so its requests share the talker's quota. A line about a game event skips
it: the game's own affect hint (`sad` for a boom) gives the face and the voice
(`src/app/lib/line-hints.ts`), so that line starts about 1.6 s sooner and its
face agrees with the reflex. It names the face by id, so the map entry's motion
(Droop for that boom) plays once, with the reflex, not again as the line starts.

`useVtuberShow` logs each expression and motion to the browser console with an
`[avatar]` prefix. Only the classifier of the package's
[Text-Driven Director](https://github.com/zeikar/charivo/blob/main/packages/avatar/README.md#text-driven-director) is
used.

## Gaze

Gaze is a rule, not an LLM decision, and not the mouse (`src/app/lib/gaze.ts`).
While a show runs she reads the chat as she works out an answer to it and gives
the answer to the viewers, watches the game in play (the board, or the High-Low
table while a deck plays) and what she is about to play (the cell she picks, or
the next card while a call is pending and not yet turned), splits talk about
her play between the game and the viewers, and glances at a super chat, a boom
or a bust (at the next card). The direction comes from where those are drawn, in
either view. It is an `ambient` claim through `charivo.react()`, so any other
gaze wins. The eyes follow it and the head turns a little after them (Iki's own
follow, about 10° at a full turn), on top of the idle drift.

## When she is speaking

The Director never reads Charivo events. It
is busy from calling `port.speak()` until that promise settles, and it starts a
line only when it is not busy. (The stage's status indicator is separate: it
shows "speaking" while TTS audio is active, between `tts:audio:start` and
`tts:audio:end`, and "thinking" while a line is in flight with no audio.) The
cascade adapter makes that true: a brain turn settles once its reply has been
spoken, cut or has failed, and `brain.submit(input).done` never rejects. The
adapter maps the turn's `BrainTurnResult` onto the port: `completed` and
`cancelled` carry over with the reply's text, `failed` (a generation, render
or TTS failure, or a reply that `review` withheld) is `"failed"` with the
error's message, and `silent` is also `"failed"`, because every line asks for
a reply (`respond: "must"` on events, the default on chat and cues). The
adapter is the only submitter, so a cancelled turn can only come from the
Director's own `interrupt()`, which is `brain.interrupt()`.

If `interrupt()` rejects, audio may still be playing, so the show ends as
`failed` and the adapter refuses every later line. The only recovery is a page
reload.

## The policy

The policy (`src/director/policy.ts`, pure) ranks and filters events:

| Input                             | Priority    | Ignored when                                                                                                                                       | Expires                                         |
| --------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Ending cue                        | -1 (lowest) | never                                                                                                                                              | no                                              |
| Segment cue                       | 4           | never                                                                                                                                              | no                                              |
| Super chat, or `high` agent event | 3           | empty; agent event past its own deadline or before the earliest permitted start (`expired`); queue full, not counting the agent's own lower-priority lines it drops (a repeat viewer or source is not limited) | chat never; agent at its deadline, at most 30 s |
| Chat, or `normal` agent event     | 2           | empty; agent event past its own deadline; same viewer within 10 s, or same source within the agent cooldown; queue full                            | chat never; agent at its deadline, at most 30 s |
| `low` agent event                 | 1           | as `normal`                                                                                                                                        | at its deadline, at most 30 s                   |
| Idle filler                       | 0           | anything is playing or waiting                                                                                                                     | n/a                                             |

The queue holds at most five chats and three agent events. Equal priorities are
spoken in arrival order. The agent cooldown is 10 s by default and 750 ms in
the show (`SHOW_DIRECTOR_CONFIG`, set from `show-plan.ts`): each game paces its
own lines, so the cooldown only stops a burst. It sits 250 ms under the least
time High-Low leaves between two lines, 1 s, which is a call's result following
a quickly finished announcement by the pending minimum alone (the Director times
each event as its frame arrives, not as the game sends it); a routine call takes
2.2 s. Minesweeper never sent inside 10 s, so its behavior is unchanged. A super chat or `high` event interrupts idle filler, a
`high` agent event also a line about that agent's own earlier event (a boom or a win cuts
the line about the guess before it), and only if 15 s have passed since the last
interrupt; otherwise it waits in the queue, behind a viewer's chat or a cue. The
line an interrupt was for starts as soon as the cut has settled, without the
line interval. A `high` agent event also drops that agent's lower-priority
events still queued, logged as `superseded`, so older news is not spoken after
it. Queued chat is spoken by priority once the current line ends, so a segment
cue can still go first, and pacing applies. A segment start also discards queued
idle filler. The ending cue ranks last: once it is accepted, new chat and agent
events are ignored (`show-ending`), what was already queued is spoken first, and
the show finishes when the ending line settles.

## Typed inputs

The brain takes three kinds of input (plus a silent variant of `event`), so no text has to carry
a tag and the character's prompt needs no protocol (`src/director/line-input.ts`
builds them):

- `{ kind: "user", speaker, text }`: a viewer said this; answer them. Kept in
  history.
- `{ kind: "direction", text }`: a private stage direction; act on it, never
  mention it. A direction defaults to ephemeral: it rides on the request that
  answers it and is never stored.
- `{ kind: "event", source, text, respond: "must" }`: something happened in the
  character's world; react to it in character. The brain would answer an event
  by default only when no turn is under way and the character is free, but the Director starts a line
  only when it should be spoken, so it asks for the reply.
- `{ kind: "event", source: "game", text, respond: "silent", history: { replaceKey: "game:state" } }`:
  the game's `context`. It is stored, replacing the previous state, and never
  starts a reply or a line.

Viewer names and text, and agent source names and text, are still flattened to
one line and length capped, because they come from outside the show. Gemini folds every system message into its system instruction,
so the app creates the LLM manager with `directionRole: "user"` for both
providers and a direction reaches the model as a user turn (see the
[LLM guide](https://github.com/zeikar/charivo/blob/main/docs/guide/llm.md)).

## The cue-echo review

The brain hands `review` the reply and a snapshot of
the request's `direction` entries before anything is shown or spoken
(`src/app/lib/reply-review.ts`). A reply that repeats a stage direction
verbatim (30 characters or more of it, ignoring case and spacing) makes
`review` throw, so the turn ends `failed` at `generate`, the line is reported
failed ("Reply withheld: it repeated a stage direction") and nothing is spoken.
A paraphrase of a cue is still spoken and can only be counted afterwards. A
reply that passes is then cut to 160 characters (`SPOKEN_REPLY_MAX_CHARS`), at a
sentence end or else a word end, before it is classified, shown, spoken and
stored, so a line stays near one short sentence even if the model runs on. The
cap is here and not in the chat route, which also carries the classifier's JSON
reply that a cap this low could cut open; the route keeps its own 1,190
character cut (see [Chat and voice](./chat-and-voice.md)).

The Director panel's leak counter flags a spoken reply that contains the word
"director". It cannot catch a paraphrase, and it also flags an innocent "film
director".

## An open gap in Charivo

`@charivo/llm` frames every event as information, "not instructions and not
speech addressed to you"
([`message-converter.ts`](https://github.com/zeikar/charivo/blob/main/packages/llm/src/message-converter.ts)),
and has no way to mark one as the character's own action. A game event here is
the character's own move, and reactions to it came out as a commentator's verdict ("Smart
to cash out"), so the persona carries the rule that it is her move, said in the
first person.

## A realtime adapter

A realtime adapter would satisfy the same port without touching the
Director. `speak()` would send the prompt over the session and settle when the
response ends or is cancelled, and `interrupt()` would cancel the response. Not
built here.

## Mapping to a talker and skill agents

The module follows a simple model of an agent that appears to act on its own:

| Part                                 | Here                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Perception                           | the event sources                                                                                        |
| Reflex (cheap, immediate decisions)  | `policy.ts`, which decides without calling a model                                                       |
| Conscious (deliberate, in character) | the cascade brain over Charivo's LLM                                                                     |
| Action                               | `CharacterPort`, then the brain's `perform()` on the body, with the classified expression, motion and style |

The talker is the character. Skill agents are separate processes that do work
the talker should not, such as playing a game. They exchange information with it
like this:

```text
skill agent --- events ---------------> Director --> brain (cascade + LLM) --> body (perform)
skill agent <-- commands (LLM tools) ----------------- brain
skill agent --- async results, as events --> Director
```

One part is **not built**: the command arrow from the talker (the talker
delegating work to an agent through LLM tools). The game agent builds the other
two arrows: its events reach the Director, and the operator or the show's own
segment (not the talker) starts and cancels its tasks over an A2A-shaped control
plane (see [The game](./game.md)). The game agent really plays Minesweeper
and High-Low; it is not a script.

## Where this could go

- **A2A.** The game builds a hand-written, A2A-shaped control plane and an event
  source. Still missing: the official SDK and a conformant client (streaming,
  push), and the talker issuing commands through LLM tools. Nothing in the
  Director would change.
- **An event loop, not a graph workflow.** The Director reacts to events in
  continuous time and can be interrupted mid-line. A graph workflow models
  discrete steps, which fits inside a skill agent but not the show loop.
- **A single-writer assumption.** The Director assumes it is the only thing that
  starts turns. The realtime voice in Charivo's `examples/companion` breaks that,
  because a human starts turns there by speaking. Before Companion adopts the module, the port will need
  a way to report activity it did not start.
