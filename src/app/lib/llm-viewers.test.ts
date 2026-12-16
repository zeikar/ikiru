import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LLMMessage } from "@charivo/core";

import {
  MAX_TEXT_LENGTH,
  type ChatEvent,
  type ExternalShowEvent,
} from "../../director";
import { createRng } from "../../game/rng";
import { createLLMViewers, LLM_VIEWERS } from "./llm-viewers";
import { EMPTY_SHOW_LOG, type ShowLog } from "./show-log";

const spoken: ShowLog = {
  dropped: 0,
  entries: [
    {
      kind: "line-start",
      at: 0,
      line: {
        id: "1",
        source: "idle",
        priority: 0,
        input: { kind: "direction", text: "SECRET CUE" },
        createdAt: 0,
      },
    },
    {
      kind: "line-end",
      at: 1,
      line: {
        id: "1",
        source: "idle",
        priority: 0,
        input: { kind: "direction", text: "SECRET CUE" },
        createdAt: 0,
      },
      result: { status: "completed", text: "Sleep seems inefficient." },
      leak: false,
    },
  ],
};

function setup({
  call = async () => "hello there",
  isEnabled = () => true,
  log = () => EMPTY_SHOW_LOG,
}: {
  call?: (
    messages: LLMMessage[],
    options?: { signal?: AbortSignal },
  ) => Promise<string>;
  isEnabled?: () => boolean;
  log?: () => ShowLog;
} = {}) {
  const spy = vi.fn(call);
  const events: ChatEvent[] = [];
  const onError = vi.fn();
  const source = createLLMViewers({
    client: { call: spy },
    isEnabled,
    log,
    onError,
    random: createRng(7),
  });
  source.start((event: ExternalShowEvent) => {
    if (event.kind === "chat") events.push(event);
  });
  return { source, events, onError, call: spy };
}

describe("createLLMViewers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives every viewer one turn a round, at least 12 s apart", async () => {
    const at: number[] = [];
    const { events, source } = setup({
      call: async () => {
        at.push(Date.now());
        return "hello there";
      },
    });
    // The first message plus the longest gaps, so nobody can be left over; the
    // next round may have begun.
    await vi.advanceTimersByTimeAsync(
      12_000 + (LLM_VIEWERS.length - 1) * 30_000,
    );
    const round = events.slice(0, LLM_VIEWERS.length);
    source.stop();
    expect(new Set(round.map(({ viewer }) => viewer)).size).toBe(
      LLM_VIEWERS.length,
    );
    const gaps = at.slice(1).map((time, i) => time - at[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(12_000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(30_000);
    expect(
      round.filter(({ highlighted }) => highlighted).map((e) => e.viewer),
    ).toEqual(["yui"]);
  });

  it("shows the model what was said on stream, never a cue", async () => {
    const { call, source } = setup({ log: () => spoken });
    await vi.advanceTimersByTimeAsync(12_000);
    source.stop();
    const sent = JSON.stringify(call.mock.calls[0][0]);
    expect(sent).toContain("Sleep seems inefficient.");
    expect(sent).not.toContain("SECRET CUE");
  });

  it.each([
    ["NAME: “nice one”", "nice one"],
    ["NAME (chat): nice one", "nice one"],
    ['"NAME: nice one"', "nice one"],
    ["nice\n one", "nice one"],
    ['"alive" is a low bar', '"alive" is a low bar'],
  ])("cleans %j", async (reply, expected) => {
    const { events, source } = setup({
      call: async (messages) => {
        const name = /Write (\S+)'s next/.exec(messages[1].content)![1];
        return reply.replace("NAME", name);
      },
    });
    await vi.advanceTimersByTimeAsync(12_000);
    source.stop();
    expect(events.map(({ text }) => text)).toEqual([expected]);
  });

  it("drops an empty reply and caps a long one", async () => {
    const empty = setup({ call: async () => "  " });
    const long = setup({ call: async () => "blanket ".repeat(150) });
    await vi.advanceTimersByTimeAsync(12_000);
    empty.source.stop();
    long.source.stop();
    expect(empty.events).toEqual([]);
    expect(long.events[0].text.length).toBeLessThanOrEqual(MAX_TEXT_LENGTH);
  });

  it("makes no request while disabled, and starts once enabled", async () => {
    let enabled = false;
    const { call, events, source } = setup({ isEnabled: () => enabled });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(call).not.toHaveBeenCalled();
    enabled = true;
    await vi.advanceTimersByTimeAsync(30_000);
    source.stop();
    expect(events.length).toBeGreaterThan(0);
  });

  it("drops a message that arrives after the switch was turned off", async () => {
    let enabled = true;
    const { events, source } = setup({
      isEnabled: () => enabled,
      call: async () => {
        enabled = false;
        return "late";
      },
    });
    await vi.advanceTimersByTimeAsync(60_000);
    source.stop();
    expect(events).toEqual([]);
  });

  it("reports a failed request and carries on", async () => {
    let calls = 0;
    const { events, onError, source } = setup({
      call: async () => {
        if (++calls === 1) throw new Error("boom");
        return "still here";
      },
    });
    await vi.advanceTimersByTimeAsync(45_000);
    source.stop();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(events[0].text).toBe("still here");
  });

  it("aborts the request in flight on stop() and goes quiet", async () => {
    let signal: AbortSignal | undefined;
    const { call, events, onError, source } = setup({
      call: (_messages, options) =>
        new Promise((_resolve, reject) => {
          signal = options?.signal;
          signal?.addEventListener("abort", () => reject(signal!.reason));
        }),
    });
    await vi.advanceTimersByTimeAsync(12_000);
    source.stop();
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(call).toHaveBeenCalledTimes(1);
    expect(events).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
  });
});
