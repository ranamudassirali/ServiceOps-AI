import { z } from "zod";
import { addressSchema } from "@/lib/validation/address";

export const findCustomerInputSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(7).optional(),
  customerId: z.string().uuid().optional(),
}).refine((v) => v.email || v.phone || v.customerId, {
  message: "Provide email, phone, or customerId",
});

export const createCustomerInputSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(10),
  address: addressSchema,
});

export const validateServiceAreaInputSchema = z.object({
  address: addressSchema,
});

export const getServiceDetailsInputSchema = z.object({
  serviceId: z.string().uuid().optional(),
  serviceCode: z.string().optional(),
}).refine((v) => v.serviceId || v.serviceCode, {
  message: "Provide serviceId or serviceCode",
});

export const listServiceCatalogInputSchema = z.object({});

export const calculateServiceQuoteInputSchema = z.object({
  serviceId: z.string().uuid(),
  urgency: z.enum(["low", "normal", "high", "emergency"]).default("normal"),
  address: addressSchema.optional(),
});

export const getAvailableSlotsInputSchema = z.object({
  serviceId: z.string().uuid(),
  fromDate: z.string().datetime(),
  toDate: z.string().datetime(),
  address: addressSchema,
});

export const getEligibleTechniciansInputSchema = z.object({
  serviceId: z.string().uuid(),
  slotStart: z.string().datetime(),
  slotEnd: z.string().datetime(),
});

export const rankEligibleTechniciansInputSchema = getEligibleTechniciansInputSchema.extend({
  technicianIds: z.array(z.string().uuid()).min(1),
});

export const validateBookingInputSchema = z.object({
  customerId: z.string().uuid(),
  serviceId: z.string().uuid(),
  technicianId: z.string().uuid(),
  slotStart: z.string().datetime(),
  slotEnd: z.string().datetime(),
  quotedPriceCents: z.number().int().nonnegative(),
  address: addressSchema,
  customerConfirmed: z.boolean(),
  serviceRequestId: z.string().uuid().optional(),
});

export const createBookingInputSchema = validateBookingInputSchema.extend({
  idempotencyKey: z.string().min(8).max(128),
});

export const markTechnicianUnavailableInputSchema = z.object({
  technicianId: z.string().uuid(),
  unavailableFrom: z.string().datetime(),
  unavailableUntil: z.string().datetime().optional(),
  reason: z.string().min(3),
});

export const getAffectedAppointmentsInputSchema = z.object({
  disruptionId: z.string().uuid().optional(),
  technicianId: z.string().uuid(),
  from: z.string().datetime(),
  until: z.string().datetime().optional(),
});

export const generateRecoveryCandidatesInputSchema = z.object({
  disruptionId: z.string().uuid(),
});

export const validateRecoveryPlanInputSchema = z.object({
  recoveryPlanId: z.string().uuid(),
});

export const applyRecoveryPlanInputSchema = z.object({
  recoveryPlanId: z.string().uuid(),
  approvalId: z.string().uuid(),
});

export const createNotificationInputSchema = z.object({
  customerId: z.string().uuid().optional(),
  channel: z.enum(["email", "sms", "in_app"]),
  recipient: z.string().min(3),
  subject: z.string().optional(),
  body: z.string().min(1),
  relatedEntityType: z.string().optional(),
  relatedEntityId: z.string().uuid().optional(),
});

export const calculateBusinessImpactInputSchema = z.object({
  recoveryPlanId: z.string().uuid().optional(),
  disruptionId: z.string().uuid().optional(),
}).refine((v) => v.recoveryPlanId || v.disruptionId, {
  message: "Provide recoveryPlanId or disruptionId",
});

export const toolValidationErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  field: z.string().optional(),
});

export type ToolValidationError = z.infer<typeof toolValidationErrorSchema>;