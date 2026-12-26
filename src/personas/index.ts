import type { PersonaId, PersonaReport } from "../types";
import { runGremlin } from "./gremlin";
import { runDoubleClicker } from "./doubleclicker";
import { runAbandoner } from "./abandoner";

export type PersonaRunner = (ctx: {
  targetUrl: string;
  screenshotPath: string;
}) => Promise<PersonaReport>;

export interface PersonaEntry {
  id: PersonaId;
  displayName: string;
  run: PersonaRunner;
}

export const PERSONAS: PersonaEntry[] = [
  { id: "gremlin", displayName: "The 0000 Bypass Gremlin", run: runGremlin },
  { id: "doubleclicker", displayName: "The 3G Double-Clicker", run: runDoubleClicker },
  { id: "abandoner", displayName: "The Mid-Thought Abandoner", run: runAbandoner }
];

export function personaById(id: PersonaId): PersonaEntry | undefined {
  return PERSONAS.find((persona) => persona.id === id);
}

export { runGremlin, runDoubleClicker, runAbandoner };
