// A character for the tests whose figures follow from its settings (seeded
// boards and decks, line timing), so editing character.ts does not move them.
import type { AffectMap, Character } from "@charivo/core";
import type { HighLowStyle } from "./game/high-low/style";
import type { PlayStyle } from "./game/play-style";

export const TEST_CHARACTER: Character = {
  id: "test-host",
  name: "Test Host",
  voice: { instructions: "Plain and calm." },
};

export const TEST_VOICE_STYLES: Record<string, string> = {
  laugh: "Very excited.",
  sad: "Soft and sad.",
};

export const TEST_AFFECT_MAP: AffectMap = {
  happy: [
    { expressionId: "smile" },
    { expressionId: "laugh", minIntensity: 0.8, motion: { group: "Bounce" } },
  ],
  surprised: { expressionId: "surprised" },
  sad: { expressionId: "sad", motion: { group: "Droop" } },
  angry: { expressionId: "angry" },
  nervous: { expressionId: "nervous" },
  relieved: { expressionId: "relieved" },
};

export const TEST_PLAY_STYLE: PlayStyle = {
  digest: "Plays by feel and goes with the cell that feels safer.",
  riskMargin: 0.05,
  hesitationMs: 2500,
  flagMines: true,
  opening: "center",
  skill: "novice",
};

export const TEST_HIGH_LOW_STYLE: HighLowStyle = {
  digest: "Plays by feel and banks a big pot on an unsure call.",
  hesitationMs: 2500,
  closeMargin: 0.1,
  bigPot: 300,
  talkEvery: 3,
};
