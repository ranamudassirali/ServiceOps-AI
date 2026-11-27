import { NextResponse } from "next/server";
import { z } from "zod";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { continueBookingAfterClarification } from "@/lib/workflows/booking-preparation";

const continueSchema = z.object({
  clarificationResponse: z.string().min(1).max(2000),
});

type Params = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const parsed = continueSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }

  const client = requireServiceSupabase();
  try {
    const result = await continueBookingAfterClarification(
      client,
      scope,
      runId,
      parsed.data.clarificationResponse,
    );
    return NextResponse.json({
      runId: result.runId,
      status: result.status,
      customerFacingResponse: result.state.customerFacingResponse,
      simulated: result.state.executionMode === "mock",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Continue failed";
    return NextResponse.json({ error: "CONTINUE_FAILED", message }, { status: 400 });
  }
}