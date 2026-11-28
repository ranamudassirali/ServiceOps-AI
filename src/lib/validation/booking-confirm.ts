import { z } from "zod";

export const confirmBookingBodySchema = z.object({
  customerConfirmed: z.boolean(),
  idempotencyKey: z.string().min(8).max(128),
  decline: z.boolean().optional(),
});

export type ConfirmBookingBody = z.infer<typeof confirmBookingBodySchema>;