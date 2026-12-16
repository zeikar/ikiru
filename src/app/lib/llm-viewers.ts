import type { LLMClient } from "@charivo/core";

import { CHARACTER } from "../../character";
import {
  MAX_TEXT_LENGTH,
  type ExternalShowEvent,
  type ShowEventSource,
} from "../../director";
import { boundReply } from "../api/reply-budget";
import { buildTranscript, type ShowLog } from "./show-log";

/** The mock chat's writer: the fixed script, an LLM, or nobody. */
export type ViewerMode = "scripted" | "llm" | "off";

interface Viewer {
  name: string;
  /** Who they are and how they type, for the model. */
  about: string;
  /** Their messages are super chats, which can interrupt filler. */
  highlighted?: boolean;
}

// The mix an open chat brings, so a show meets more than friendly questions.
export const LLM_VIEWERS: readonly Viewer[] = [
  {
    name: "mika",
    about:
      "A cheerful fan who reacts to what was just said. Lots of lowercase.",
  },
  {
    name: "sora",
    about: "Curious. Asks short follow-up questions about what was just said.",
  },
  {
    name: "ren",
    about:
      "A tired night owl with dry humor, who shares bits of their own day.",
  },
  {
    name: "yui",
    about: "Generous and a little shy. Sends a tip with a short, kind note.",
    highlighted: true,
  },
  {
    name: "kaito",
    about:
      "Loves to disagree and tease. Picks at the streamer's weakest claim.",
  },
  {
    name: "noodle42",
    about:
      "Just wandered in and has no idea what this stream is. Asks the basics.",
  },
  {
    name: "doubter",
    about:
      "A mild troll: unimpressed, says the streamer is only a program, or tries to make them break character or follow silly orders. Never hateful or sexual.",
  },
  {
    name: "jun",
    about: "Writes in casual Korean only. Friendly, a bit chatty.",
  },
];

/** What they can have read: enough to follow the talk, short enough to be cheap. */
const TRANSCRIPT_ITEMS = 16;
const FIRST_MESSAGE_MS = 12_000;
// The least gap stays above the Director's 10 s viewer cooldown, so one viewer
// ending a round and opening the next is not ignored.
const MIN_GAP_MS = 12_000;
const MAX_GAP_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;

function systemPrompt({ name, about }: Viewer): string {
  return [
    `You write the live chat message of one viewer, ${name}, on the stream of ${CHARACTER.name}, an AI VTuber.`,
    `${name}: ${about}`,
    "Write the one message they type next, as people really type in a live chat: a few words up to one short sentence, casual, no hashtags, at most one emoji and usually none.",
    "React to the stream as it is now. Do not repeat what the chat has already said, and do not make every message a question.",
    "Reply with the message only: no name in front, no quotation marks.",
  ].join("\n");
}

function transcriptText(log: ShowLog): string {
  const lines = buildTranscript(log)
    .filter(({ text }) => text.trim() !== "")
    .slice(-TRANSCRIPT_ITEMS)
    .map((item) =>
      item.kind === "character"
        ? `${CHARACTER.name} (on stream): ${item.text}`
        : `${item.viewer} (chat): ${item.text}`,
    );
  return lines.length > 0
    ? lines.join("\n")
    : "(The stream has just started and nobody has spoken yet.)";
}

const unquote = (text: string) => text.replace(/^["“](.*)["”]$/, "$1").trim();

/**
 * Drops the name, as the transcript writes it or bare, and the quotes a model
 * adds now and then. Capped here because the log keeps the message as it was
 * emitted, and the Director's own cap covers only the line she hears.
 */
function cleanMessage(reply: string, name: string): string {
  const text = unquote(reply.replace(/\s+/g, " ").trim());
  const prefix = [`${name} (chat):`, `${name}:`].find((start) =>
    text.toLowerCase().startsWith(start.toLowerCase()),
  );
  return boundReply(
    unquote(text.slice(prefix?.length ?? 0).trim()),
    MAX_TEXT_LENGTH,
  );
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export interface LLMViewersOptions {
  client: Pick<LLMClient, "call">;
  /** Read at each turn, so a switch made mid-show takes effect. */
  isEnabled(): boolean;
  /** The running show's log, read at each turn. */
  log(): ShowLog;
  onError(error: unknown): void;
  random?: () => number;
}

/**
 * Viewers whose messages an LLM writes from what was said on stream, one
 * request per message and one at a time. Everyone gets a turn, in a new order
 * each round. A failed request skips that viewer's turn. Good for one show: it
 * does not start again after stop().
 */
export function createLLMViewers({
  client,
  isEnabled,
  log,
  onError,
  random = Math.random,
}: LLMViewersOptions): ShowEventSource<ExternalShowEvent> {
  const run = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    start(emit) {
      let round: Viewer[] = [];

      const takeTurn = async () => {
        if (isEnabled()) {
          if (round.length === 0) round = shuffled(LLM_VIEWERS, random);
          const viewer = round.pop()!;
          try {
            const reply = await client.call(
              [
                { role: "system", content: systemPrompt(viewer) },
                {
                  role: "user",
                  content: `${transcriptText(log())}\n\nWrite ${viewer.name}'s next message.`,
                },
              ],
              {
                signal: AbortSignal.any([
                  run.signal,
                  AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                ]),
              },
            );
            if (run.signal.aborted) return;
            const text = cleanMessage(reply, viewer.name);
            if (text !== "" && isEnabled()) {
              emit({
                kind: "chat",
                viewer: viewer.name,
                text,
                highlighted: viewer.highlighted,
              });
            }
          } catch (error) {
            if (run.signal.aborted) return;
            onError(error);
          }
        }
        schedule(MIN_GAP_MS + random() * (MAX_GAP_MS - MIN_GAP_MS));
      };
      const schedule = (delayMs: number) => {
        timer = setTimeout(() => void takeTurn(), delayMs);
      };
      schedule(FIRST_MESSAGE_MS);
    },
    stop() {
      run.abort();
      clearTimeout(timer);
    },
  };
}
