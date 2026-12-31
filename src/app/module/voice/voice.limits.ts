import type { Limit } from "../../lib/throttle.js";

/** Counted per business */
export const VOICE_LIMITS = {
  add: { name: "voice:add", max: 20, minutes: 60 },
} satisfies Record<string, Limit>;

export const MAX_VOICES = 20;

/** 45 seconds of phone sound are 720 kB */
export const MAX_FILE = "800kb";
