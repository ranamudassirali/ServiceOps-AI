import { z } from "zod";

export const addressSchema = z.object({
  line1: z.string().min(1),
  line2: z.string().optional(),
  city: z.string().min(1),
  state: z.string().length(2).default("TX"),
  postalCode: z.string().min(5),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
});

export type AddressInput = z.infer<typeof addressSchema>;