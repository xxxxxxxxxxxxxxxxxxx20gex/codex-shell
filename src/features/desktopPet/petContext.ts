import { createContext } from "react";
import type { PetState } from "./petController";
import type { SpriteStore } from "./useSprite";

// Only the main window owns preferences and edits the library.
export const PetContext = createContext<{
  pet: PetState | null;
  sprites: SpriteStore;
  setManaging: (open: boolean) => void;
} | null>(null);
