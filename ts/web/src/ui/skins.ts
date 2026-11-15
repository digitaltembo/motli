import { say } from "../text";

export type Skin = "minimal" | "midnight" | "tabletop";

export const SKINS: { id: Skin; name: string }[] = [
  { id: "minimal", name: say("skin.minimal") },
  { id: "midnight", name: say("skin.midnight") },
  { id: "tabletop", name: say("skin.tabletop") },
];
