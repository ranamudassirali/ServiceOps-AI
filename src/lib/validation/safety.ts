import { z } from "zod";

const HAZARD_PATTERNS = [
  /gas\s+leak/i,
  /smell\s+gas/i,
  /carbon\s+monoxide/i,
  /\bco\s+alarm/i,
  /electrical\s+fire/i,
  /sparks\s+and\s+smoke/i,
];

export const classifySafetyInputSchema = z.object({
  message: z.string().min(1),
});

export type SafetyClassification = {
  hazardous: boolean;
  escalation: "none" | "dispatch" | "emergency_script";
  matchedRule?: string;
};

/** Deterministic safety routing — complements future LLM triage. */
export function classifySafetyConcern(message: string): SafetyClassification {
  for (const pattern of HAZARD_PATTERNS) {
    if (pattern.test(message)) {
      if (/carbon\s+monoxide|co\s+alarm/i.test(message)) {
        return { hazardous: true, escalation: "emergency_script", matchedRule: "carbon_monoxide" };
      }
      return { hazardous: true, escalation: "dispatch", matchedRule: "gas_or_fire_hazard" };
    }
  }
  return { hazardous: false, escalation: "none" };
}