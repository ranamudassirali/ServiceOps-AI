import { NextResponse } from "next/server";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";

export async function GET() {
  return withReadSessionRoute(async ({ scope, client }) => {
    const { data, error } = await client
      .from("services")
      .select("code, name, description, base_price_cents, duration_minutes, priority_tier, requires_estimate")
      .eq("demo_session_id", scope.demoSessionId)
      .order("code", { ascending: true });

    if (error) {
      return NextResponse.json({ error: "LOAD_FAILED", message: error.message }, { status: 500 });
    }

    const services = (data ?? []).map((s) => ({
      code: s.code,
      name: s.name,
      description: s.description,
      basePriceCents: s.base_price_cents,
      durationMinutes: s.duration_minutes,
      priorityTier: s.priority_tier,
      requiresEstimate: s.requires_estimate,
    }));

    return NextResponse.json({
      businessName: "Texas Comfort HVAC",
      timezone: "America/Chicago",
      services,
    });
  });
}