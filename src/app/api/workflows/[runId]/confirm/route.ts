import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { confirmBookingBodySchema } from "@/lib/validation/booking-confirm";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";

type Params = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Demo session required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const parsed = confirmBookingBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_INPUT", message: parsed.error.message },
      { status: 400 },
    );
  }

  const client = requireServiceSupabase();
  const result = await runBookingConfirmation(client, scope, runId, parsed.data);

  if (!result.ok) {
    const status =
      result.code === "NOT_FOUND"
        ? 404
        : result.code === "CONFIRMATION_REQUIRED" || result.code === "INVALID_STATE"
          ? 400
          : result.code === "SCHEDULE_CONFLICT" || result.code === "PRICE_MISMATCH" || result.code === "STALE_PROPOSAL"
            ? 409
            : 422;
    return NextResponse.json(result, { status });
  }

  return NextResponse.json(result);
}