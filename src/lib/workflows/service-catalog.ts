import type { ToolContext } from "@/lib/tools/context";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { runOrchestratorTool } from "@/lib/agents/tool-bridge";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";

export type { CompactServiceCatalogEntry };
import type { TriageOutput } from "@/lib/agents/schemas";

const PLACEHOLDER_CODES = new Set([
  "UNVERIFIED",
  "UNKNOWN",
  "TBD",
  "PENDING",
  "NONE",
  "N/A",
]);

/** Map common model typos to catalogue codes when the target exists. */
const CODE_ALIASES: Record<string, string> = {
  AC_DIAGNOSTIC: "AC_DIAG",
  AC_DIAGNOSTIC_VISIT: "AC_DIAG",
  AC_DIAGNOSIS: "AC_DIAG",
  HVAC_DIAG: "AC_DIAG",
  HEAT_DIAGNOSTIC: "HEAT_DIAG",
};

export function formatCatalogueForPrompt(entries: CompactServiceCatalogEntry[]): string {
  return entries.map((e) => `${e.code}: ${e.name} — ${e.description}`).join("\n");
}

export function catalogueCodeSet(entries: CompactServiceCatalogEntry[]): Set<string> {
  return new Set(entries.map((e) => e.code));
}

export type CatalogueLookupResult =
  | { ok: true; code: string; serviceId?: string; normalizedFrom?: string }
  | {
      ok: false;
      reason: "not_in_catalog" | "placeholder" | "empty";
      suggestion?: string;
      candidates?: string[];
    };

export function resolveServiceCodeAgainstCatalog(
  rawCode: string,
  entries: CompactServiceCatalogEntry[],
): CatalogueLookupResult {
  const trimmed = rawCode.trim().toUpperCase();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (PLACEHOLDER_CODES.has(trimmed)) return { ok: false, reason: "placeholder" };

  const codes = catalogueCodeSet(entries);
  if (codes.has(trimmed)) {
    return { ok: true, code: trimmed, serviceId: undefined };
  }

  const alias = CODE_ALIASES[trimmed];
  if (alias && codes.has(alias)) {
    return { ok: true, code: alias, normalizedFrom: trimmed };
  }

  if (trimmed.endsWith("_DIAGNOSTIC")) {
    const candidate = trimmed.replace(/_DIAGNOSTIC$/, "_DIAG");
    if (codes.has(candidate)) {
      return { ok: true, code: candidate, normalizedFrom: trimmed };
    }
  }

  const byPrefix = entries.filter(
    (e) => e.code.startsWith(trimmed.slice(0, 4)) || trimmed.startsWith(e.code.slice(0, 4)),
  );
  if (byPrefix.length === 1) {
    return { ok: true, code: byPrefix[0]!.code, normalizedFrom: trimmed };
  }

  return {
    ok: false,
    reason: "not_in_catalog",
    candidates: byPrefix.length ? byPrefix.map((e) => e.code) : [...codes].slice(0, 6),
  };
}

export function triageNeedsServiceClarification(
  requestText: string,
  lookup: Extract<CatalogueLookupResult, { ok: false }>,
): string {
  const codes = lookup.candidates?.length ? lookup.candidates.join(", ") : "see catalogue";
  return `We need the exact service type from our catalogue. Your request mentioned: "${requestText.slice(0, 120)}". Which service code applies? Options include: ${codes}.`;
}

export async function loadCompactServiceCatalogWithAudit(
  ctx: ToolContext,
  phase = "catalogue_grounding",
): Promise<{ entries: CompactServiceCatalogEntry[]; audit: ToolExecutionAudit }> {
  const { toolResult, audit } = await runOrchestratorTool("listServiceCatalog", {}, ctx, phase);
  if (!toolResult.ok || !Array.isArray(toolResult.data)) {
    throw new Error("Failed to load service catalogue for session.");
  }
  return { entries: toolResult.data as CompactServiceCatalogEntry[], audit };
}

export function applyCatalogueToTriage(
  triage: TriageOutput,
  resolution: Extract<CatalogueLookupResult, { ok: true }>,
): TriageOutput {
  return {
    ...triage,
    serviceCode: resolution.code,
    serviceId: resolution.serviceId ?? triage.serviceId,
    decisionSummary: resolution.normalizedFrom
      ? `${triage.decisionSummary} (catalogue code ${resolution.code}, was ${resolution.normalizedFrom})`.slice(0, 200)
      : triage.decisionSummary,
  };
}