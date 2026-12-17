import { CHARACTER } from "../../character";
import type { ScriptEntry } from "./scripted-source";

// Spaced well past the 9 s line interval and the 10 s viewer cooldown, so each
// message gets its own turn. The lines go with the bundled character's topics, whose
// segments start at 1:00, 3:15, 5:30 and 7:45; the one at 3:20 waits out the cue
// before it. The High-Low simulations pin figures that depend on these times.
export const FAKE_VIEWER_SCRIPT: readonly ScriptEntry[] = [
  {
    atMs: 15_000,
    event: {
      kind: "chat",
      viewer: "mika",
      text: `Hi ${CHARACTER.name}! Just got here.`,
    },
  },
  {
    atMs: 40_000,
    event: {
      kind: "chat",
      viewer: "sora",
      text: "Evening! What are we chatting about today?",
    },
  },
  {
    atMs: 85_000,
    event: {
      kind: "chat",
      viewer: "ren",
      text: "I only slept four hours last night.",
    },
  },
  {
    atMs: 130_000,
    event: {
      kind: "chat",
      viewer: "yui",
      text: "Here's a little something for the stream! Do you ever sleep?",
      highlighted: true,
    },
  },
  {
    atMs: 200_000,
    event: {
      kind: "chat",
      viewer: "kaito",
      text: "Strawberry milk is just melted ice cream, right?",
    },
  },
  {
    atMs: 265_000,
    event: {
      kind: "chat",
      viewer: "mika",
      text: "Chocolate milk is better, sorry.",
    },
  },
];
