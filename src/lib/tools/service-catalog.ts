import { z } from "zod";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { ServiceRow } from "@/types/database";

export const listServiceCatalogInputSchema = z.object({});

export type CompactServiceCatalogEntry = {
  code: string;
  name: string;
  description: string;
  tier: string;
  skills: string[];
  requiresEstimate: boolean;
};

export async function listServiceCatalog(
  ctx: ToolContext,
  _raw: unknown = {},
): Promise<ToolResult<CompactServiceCatalogEntry[]>> {
  const parsed = listServiceCatalogInputSchema.safeParse(_raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { data, error } = await ctx.client
    .from("services")
    .select("code, name, description, priority_tier, required_skills, requires_estimate, active")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("active", true)
    .order("code");

  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }

  const rows = (data ?? []) as ServiceRow[];
  const entries: CompactServiceCatalogEntry[] = rows.map((row) => ({
    code: row.code,
    name: row.name,
    description: (row.description ?? row.name).slice(0, 72),
    tier: row.priority_tier,
    skills: row.required_skills?.slice(0, 4) ?? [],
    requiresEstimate: row.requires_estimate,
  }));

  return { ok: true, data: entries };
}