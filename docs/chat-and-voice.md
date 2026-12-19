# Chat and voice

The two server routes, the voices behind them, and what a show costs the key.

## The chat route

`POST /api/chat` picks its provider from `VTUBER_LLM_PROVIDER`: unset or
`openai` uses `@charivo/server/openai`, `gemini` uses `@charivo/server/gemini`,
anything else fails the request. The model is pinned for each provider in
`src/app/api/demo-limits.ts` (`gpt-5.6-terra`, `gemini-3.5-flash-lite`). The
OpenAI model accepts `temperature` only with reasoning off, and Charivo's
OpenAI provider always sends one, so the route passes `reasoningEffort:
"none"`. The route also sets `OPENAI_LOG=off` before it builds the OpenAI
client, so the SDK cannot print a provider error body. The browser reaches it
through the remote LLM client (the hook passes `apiEndpoint: "/api/chat"`). It
serves three callers: the talker, the avatar classifier that picks an
expression and motion for each line, and the [LLM viewers](#the-mock-viewers)
when they are on. None sends tools. Its
limits are about the shape of a request, not its rate:

- a request carries at most 57 messages. The app pins `maxHistoryTurns` to 20
  (40 messages), and the route's cap is derived from the same constant plus
  the input sent on top of that window and headroom for tool messages, so a
  long show does not outgrow the route (Charivo's default of 40 turns would)
- per-message, total-size, tool-count, and tool-argument size caps bound what one
  request can make you pay for
- the model is chosen by the route, never by the request
- a reply is cut to 1,190 characters (at a sentence or word end), so a full
  history of replies still fits the request limits; the arithmetic is in
  `demo-limits.ts`
- a request must be `application/json` (else 415), and a browser request must
  come from `http://127.0.0.1:3002` or `http://localhost:3002` (else 403)
- there is no authentication, no rate limiting, and no request counting
- on a provider error the route logs a fixed message and the numeric upstream
  status only, never the error's text

## The voice

Speech costs nothing and has no quota, on either path.

### The local voice

The local voice is Qwen3-TTS on your machine, through `POST /api/tts` and
`@charivo/tts/remote` streaming. The route calls `@charivo/server/mlx-audio`,
which picks the model and caps the audio by the text's
length, because the model does not always stop: an empty text ran for 41 s. It
applies the same origin and content-type rules as `/api/chat` and refuses an
empty or over-long text. The voice
(`LOCAL_VOICE`, `LOCAL_LANGUAGE`) and the speaking style (`voice.instructions`) are the character's,
in `src/character.ts`; a line whose face has an entry in `VOICE_STYLES` there
(excited or sad) is said in that style instead. Web Speech takes no style. Lip
sync follows the real audio. The page picks its player once, as it loads, and does not switch during a show: if
the server dies, the lines after that fail.

As the page loads it has the server speak a short line, and uses Web Speech for
that page load if none comes back within 25 s. Loading the model first took 5 to
13 s, and Start waits for it. The server is unauthenticated, and
`--allowed-origins` only limits reading its answers: a page in your browser can
still make it load another model (`POST /v1/models` takes a query parameter).

Measured 2026-12-03 on an M4 with 24 GB, with the model already loaded: in a
3.5-minute show of 14 lines, the first audio came a
median 0.55 s after the request (worst 0.71 s), and each line was generated in
0.60 to 0.74 of its own length. With a video render using the GPU at the same
time, generation took 1.2 to 2.2 times the length, so speech would stutter.
Nobody has judged the sound in a show; the voice was picked from samples.

### Web Speech

Web Speech (`@charivo/tts/web`) is the fallback. Voice quality and the
available voices depend on the browser and OS, and the app does not pick
one: the browser's default voice speaks. Lip sync is simulated from the text,
because Web Speech gives no audio to analyze. The Web Speech player gives each
utterance a deadline (10 s plus 300 ms per character at the default rate); if
the browser never reports the end of an utterance, the player cancels the speech
and the line fails, so the next one can start.

Gemini TTS was tried first: the key's free tier allowed 10 requests per day
(2026-11-22), and a ten-minute show needs dozens of lines.

## The mock viewers

**Mock viewers** in the Director panel picks who writes the chat, and can change
mid-show:

- **Scripted** (the default): six fixed lines in `src/app/lib/fake-viewers.ts`
- **LLM**: eight viewers in `src/app/lib/llm-viewers.ts`, each with their own
  manner, from a fan and a newcomer to a mild troll and one who writes Korean.
  Each message is one request, written from the last 16 chat messages and spoken
  lines, so they react to what she said; they never see a cue. The first comes 12 s
  into the show, then one 12 to 30 s after the last was answered, everyone once a
  round, until the goodbye. One viewer's are
  super chats. A request that fails or passes 10 s skips that turn. Switching
  away drops the message being written, but not its request
- **Off**: the text box only

A ten-minute talk show with the LLM viewers on (2026-12-13, `gpt-5.6-terra`, read
from its log) had 26 viewer messages, all answered, and 45 replies of hers: 41 lines
spoken, 4 cut short by super chats, none failed. It took 116 requests, at most 15 in any 60 s, and about
96,000 tokens. Chat and she fed each other's jokes: blankets, from the first topic,
came up in 18 of her 45 replies, through to the goodbye. The persona has since been
told to let a running joke go after two or three lines and at a new subject; in one scripted
run of the talk segments on 2026-12-17 (not a whole show) she dropped the blankets at
the next topic and answered a viewer who brought them back in one line.

A second show on 2026-12-19, after that change, had 27 viewer messages and 44
replies of hers, none failed, in 116 requests, at most 14 in any 60 s, and about
101,000 tokens. Blankets came up once. The chat started new running jokes (a sleep "patch", peer review, a fridge) and
kept each going for a few minutes; she brought one back herself once, peer review as
her proof in "Signs of life". In "One
thing to keep" all four of her own lines were plain, and none said goodbye early.
Eight avatar classifications failed, seven of them past the 2.5 s limit; those
lines went out in her own style with no new face.

## Pacing and quotas

The Director's pacing, set in `src/app/lib/show-plan.ts`:

- `idleAfterMs` (8,000 ms, the Director's default): how long the Director
  waits, with nothing to say, before it asks for an idle line. It outlasts
  High-Low's silent cards, about 2.2 s apart, so idle talk does not fill them;
  the cost is a pause of about 8 s in a talk segment with chat quiet
- `minLineIntervalMs` (9,000 ms): the least time between the starts of two lines
- `failedLineBackoffMs` (14,000 ms): the least time from a failed line's start to
  the next line

These shape the show. They are **not request limits**. A line makes two browser
requests to `/api/chat`: one from the talker and one from the avatar classifier
(a line about a game event skips the classifier and makes one).
LLM viewers add one per message, two to five a minute, which can take
a show on Gemini past the quota below and fail her lines too. All of these count against the same key, and so do the game's LLM choices on OpenAI (at most 8 per board or deck, 60 per process). On Gemini the model's stated quota on the demo
key is 15 requests per minute; the most browser requests to `/api/chat` seen in any 60 s
window was 12, on 2026-11-23, with an earlier build's pacing. That is observed browser traffic, not proof that the limit holds: retries on the
provider side are invisible to the browser. The OpenAI path's rate limits have
not been measured.

A failed line (a provider 429 or 503, which the chat route returns as a 500, a
client timeout, or speech that fails or stalls) is logged, counted, and skipped.
It is not retried, and the show continues on schedule.
