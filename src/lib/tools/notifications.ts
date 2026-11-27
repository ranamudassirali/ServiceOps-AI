import { createNotificationInputSchema } from "@/lib/validation/tools";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { NotificationRow } from "@/types/database";

export async function createNotification(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<NotificationRow>> {
  const parsed = createNotificationInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const input = parsed.data;
  const body =
    input.channel === "sms"
      ? `[SIMULATED SMS — not sent] ${input.body}`
      : `[SIMULATED — demo outbox] ${input.body}`;

  const { data, error } = await ctx.client
    .from("notifications")
    .insert({
      demo_session_id: ctx.demoSessionId,
      customer_id: input.customerId ?? null,
      channel: input.channel,
      recipient: input.recipient,
      subject: input.subject ?? null,
      body,
      status: "simulated_queued",
      related_entity_type: input.relatedEntityType ?? null,
      related_entity_id: input.relatedEntityId ?? null,
    })
    .select("*")
    .single();

  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }
  return { ok: true, data: data as NotificationRow };
}