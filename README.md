# ikiru

An AI VTuber that runs her own stream. Ikumi opens a ten-minute show, talks
through topics or plays Minesweeper or High-Low, answers chat, fills the quiet
moments, and says goodbye, with nobody at the controls. She speaks English.

![The broadcast view mid-show: Ikumi's Minesweeper board on the left, the mock chat with a highlighted super chat at the top right, Ikumi at the bottom right, and her spoken line as a subtitle](./docs/broadcast-game.webp)

*Her lines in these screenshots are scripted stand-ins; a real show writes its own.*

[Charivo](https://github.com/zeikar/charivo) gives her a voice, a face and a
conversation, and [Iki](https://github.com/zeikar/iki) draws her. This app adds
the part they leave out: **deciding when to speak**.

It is growing into a live YouTube channel. For now it runs only on your machine,
and the viewers are a mock: a text box plus a few scripted ones, or an LLM
writing the chat (**Mock viewers** in the Director panel).

## Run it

You need Node 22.13 or later and pnpm:

```bash
git clone https://github.com/zeikar/ikiru.git
cd ikiru
pnpm install
```

Put one LLM key in `.env.local`:

```bash
# OpenAI (the default)
OPENAI_API_KEY=your_openai_api_key_here

# or Gemini
GEMINI_API_KEY=your_gemini_api_key_here
VTUBER_LLM_PROVIDER=gemini
```

Then start everything:

```bash
pnpm onair
```

`onair` needs Apple Silicon and [uv](https://docs.astral.sh/uv/), for the local
voice; elsewhere, run the [pieces](#one-piece-at-a-time) you want. It starts the
app, the voice and the game, and opens the page in its own Chrome window (or
prints the address if there is no Chrome).

1. The first time, opening the page starts a 3.1 GB voice download, and the
   browser's own voice stands in. Reload once it is done.
2. To have her play instead of talking through topics, turn on **Live game** in
   the Director panel and pick the game.
3. Press **Start**.

Ctrl-C, or quitting that Chrome (Cmd-Q; closing its window is not enough on
macOS), stops everything.

> **A show spends your key unattended.** It keeps making LLM requests until the
> ending, at least ten minutes in, or until you press **Stop**.

### One piece at a time

Only the app is required. The other two are optional, each in its own terminal:

| Command     | What it starts                          | Without it                     |
| ----------- | --------------------------------------- | ------------------------------ |
| `pnpm dev`  | The app, at `http://127.0.0.1:3002`     | No show                        |
| `pnpm tts`  | The local voice, Qwen3-TTS on port 8000 | The browser's own voice speaks |
| `pnpm game` | The game, on port 3003                  | Scripted game events           |

- **The voice** must be up before you open the page, which picks its voice once, as
  it loads.
- **The game** has to be picked before Start, so that the show plans a segment
  around it. With `OPENAI_API_KEY` set, as in the default setup, the game also asks an LLM for its hardest
  choices, at most 8 calls per board or deck and 60 per process. A key exported in
  your shell wins over `.env.local`.

### Broadcast view

Press **B** for the picture viewers see, with no controls; **B** or **Esc** comes
back. To stream it, capture this window in OBS. Opening the page as a browser
source would run a second show. Errors show only in the operator view.

The operator view shows every decision the show makes:

![The operator view in the same show: the stage with Ikumi's speech bubble, the live board, the stream chat with queued and super chat badges, and the Director panel's decision log](./docs/operator.webp)

## Make it your own character

Ikumi (Akashi Ikumi, 証いくみ) lives in one file,
[`src/character.ts`](./src/character.ts): her name, persona, talk topics, voice,
model, faces, room and the way she plays. Nothing else in the code names her, so
to run the show as someone else:

1. Edit that file.
2. Put your [Iki](https://github.com/zeikar/iki) model in `public/iki/` and your
   room picture in `public/broadcast/`, and name them there.
3. Run `pnpm test`. It checks that your model has the faces and motions you named
   and that the app accepts the rest.
4. Update the [credits](#credits) if you share it.

The show's format is separate, in `src/app/lib/show-plan.ts`: how long each part
runs, the game segments and the goodbye. Its cues, and what the game tells the
character, are in English. The scripted viewers' lines, in
`src/app/lib/fake-viewers.ts`, go with Ikumi's topics, so change them if you change
those; the LLM viewers follow what she says.

## Keep it local

The servers have no authentication, and the chat route spends your key. Every
script binds to `127.0.0.1` for that reason: do not remove the flag or deploy the
app as it is. A web page you visit can still reach the voice server while it
runs, so stop it when you are done.

## How it works

```text
viewer chat ----+
game events ----+---> Director -----> brain (LLM) ---> voice, face, subtitle
idle timer -----+     when to speak   what to say
show schedule --+
```

| Path               | What it is                                                                   |
| ------------------ | ---------------------------------------------------------------------------- |
| `src/character.ts` | The character, all of it                                                     |
| `src/director/`    | Picks the next line: priorities, pacing, interrupts. Imports nothing outside |
| `src/adapters/`    | Connects the Director to Charivo, and the game to the Director               |
| `src/game/`        | The game process: the rules, the player that picks moves, the protocol       |
| `src/app/`         | The Next.js app: the stage, the panel, the chat and voice routes             |

The details, and the reasons behind them:

- [Architecture](./docs/architecture.md): the Director's policy, what a line goes
  through before it is spoken, gaze
- [Chat and voice](./docs/chat-and-voice.md): the two routes, their limits, pacing
  and quotas
- [The game](./docs/game.md): the two games and how the character plays them
- [Game pacing](./docs/game-pacing.md): how play waits for her to finish talking
- [Game protocol](./docs/game-protocol.md): the messages between the show and the
  game

## Credits

Ikumi's model is Twin, drawn and rigged with
[Iki](https://github.com/zeikar/iki) (MIT). `public/iki/hero.iki` is a copy of
Charivo's `examples/web/public/iki/hero.iki`; refresh it from there or from Iki.

`public/broadcast/room.jpg` was generated with OpenAI's image model.

## License

[MIT](./LICENSE)
