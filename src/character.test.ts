import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AFFECT_MAP,
  CHARACTER,
  HIGH_LOW_STYLE,
  MODEL_PATH,
  PLAY_STYLE,
  ROOM_IMAGE,
  TOPICS,
  VOICE_STYLES,
} from "./character";
import {
  SYSTEM_MESSAGE_RESERVE_CHARS,
  TTS_INSTRUCTIONS_MAX_CHARS,
} from "./app/api/demo-limits";
import { parseHighLowStyle } from "./game/high-low/style";
import { parsePlayStyle } from "./game/play-style";

// Checks whichever character character.ts holds, so it fails for a mistake in
// that file or a model refresh that renames a face, not for a different choice.

const publicFile = (path: string) =>
  new URL(`../public${path}`, import.meta.url);

const FACES = Object.values(AFFECT_MAP).flat();

describe("the character", () => {
  it("has a name", () => {
    expect(CHARACTER.name.trim()).not.toBe("");
  });

  it("has something to talk about", () => {
    expect(TOPICS.length).toBeGreaterThan(0);
  });

  it("names only faces and motions its model has", () => {
    const model = JSON.parse(readFileSync(publicFile(MODEL_PATH), "utf8")) as {
      expressions?: { id: string }[];
      motions?: Record<string, unknown[]>;
    };
    expect((model.expressions ?? []).map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        ...FACES.flatMap((face) => face.expressionId ?? []),
        ...Object.keys(VOICE_STYLES),
      ]),
    );
    expect(Object.keys(model.motions ?? {})).toEqual(
      expect.arrayContaining(FACES.flatMap((face) => face.motion?.group ?? [])),
    );
  });

  it("has speaking styles short enough for the voice route", () => {
    const styles = [
      CHARACTER.voice?.instructions,
      ...Object.values(VOICE_STYLES),
    ];
    for (const style of styles) {
      expect(style?.length ?? 0).toBeLessThanOrEqual(
        TTS_INSTRUCTIONS_MAX_CHARS,
      );
    }
  });

  it("has a persona that fits the chat route's share for the system message", () => {
    const persona = `${CHARACTER.description ?? ""}${CHARACTER.personality ?? ""}`;
    // The rest is for what Charivo writes around it.
    expect(persona.length).toBeLessThanOrEqual(
      SYSTEM_MESSAGE_RESERVE_CHARS - 1_000,
    );
  });

  it("has its room picture", () => {
    expect(existsSync(publicFile(ROOM_IMAGE))).toBe(true);
  });

  it("plays in styles the game accepts", () => {
    expect(parsePlayStyle(PLAY_STYLE)).toMatchObject({ success: true });
    expect(parseHighLowStyle(HIGH_LOW_STYLE)).toMatchObject({ success: true });
  });
});
