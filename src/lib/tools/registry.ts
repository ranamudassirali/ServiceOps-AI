import { z } from "zod";
import { ToolPermission, type ToolPermissionCode } from "@/lib/security/permissions";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import {
  createCustomer,
  findCustomer,
  validateServiceArea,
} from "@/lib/tools/customers";
import {
  calculateServiceQuote,
  getBusinessPolicies,
  getServiceDetails,
} from "@/lib/tools/policies";
import { listServiceCatalog } from "@/lib/tools/service-catalog";
import {
  createBooking,
  getAvailableSlots,
  getEligibleTechnicians,
  rankEligibleTechnicians,
  validateBooking,
} from "@/lib/tools/scheduling";
import {
  applyRecoveryPlan,
  generateRecoveryCandidates,
  getAffectedAppointments,
  markTechnicianUnavailable,
  validateRecoveryPlan,
} from "@/lib/tools/recovery-tools";
import { createNotification } from "@/lib/tools/notifications";
import { calculateBusinessImpact } from "@/lib/tools/metrics";
import {
  applyRecoveryPlanInputSchema,
  calculateBusinessImpactInputSchema,
  calculateServiceQuoteInputSchema,
  createBookingInputSchema,
  createCustomerInputSchema,
  createNotificationInputSchema,
  findCustomerInputSchema,
  generateRecoveryCandidatesInputSchema,
  getAffectedAppointmentsInputSchema,
  getAvailableSlotsInputSchema,
  getEligibleTechniciansInputSchema,
  getServiceDetailsInputSchema,
  markTechnicianUnavailableInputSchema,
  rankEligibleTechniciansInputSchema,
  validateBookingInputSchema,
  validateRecoveryPlanInputSchema,
  validateServiceAreaInputSchema,
  listServiceCatalogInputSchema,
} from "@/lib/validation/tools";

export type ToolOperation = "read" | "write";

export type RegisteredTool<TInput = unknown, TOutput = unknown> = {
  name: string;
  description: string;
  operation: ToolOperation;
  permission: ToolPermissionCode;
  inputSchema: z.ZodType<TInput>;
  requiresHumanApproval: boolean;
  execute: (ctx: ToolContext, input: TInput) => Promise<ToolResult<TOutput>>;
};

export const toolRegistry = {
  findCustomer: {
    name: "findCustomer",
    description: "Find a customer in the current demo session by email, phone, or id.",
    operation: "read",
    permission: ToolPermission.READ_CUSTOMERS,
    inputSchema: findCustomerInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => findCustomer(ctx, input),
  },
  createCustomer: {
    name: "createCustomer",
    description: "Create a synthetic customer record in the current session.",
    operation: "write",
    permission: ToolPermission.WRITE_CUSTOMERS,
    inputSchema: createCustomerInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => createCustomer(ctx, input),
  },
  validateServiceArea: {
    name: "validateServiceArea",
    description: "Check whether an address is inside the Texas Comfort HVAC service area.",
    operation: "read",
    permission: ToolPermission.READ_CUSTOMERS,
    inputSchema: validateServiceAreaInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => validateServiceArea(ctx, input),
  },
  getBusinessPolicies: {
    name: "getBusinessPolicies",
    description: "Load active fictional business policies.",
    operation: "read",
    permission: ToolPermission.READ_POLICIES,
    inputSchema: z.object({}),
    requiresHumanApproval: false,
    execute: (ctx) => getBusinessPolicies(ctx),
  },
  getServiceDetails: {
    name: "getServiceDetails",
    description: "Fetch approved catalogue service pricing and skills.",
    operation: "read",
    permission: ToolPermission.READ_SERVICES,
    inputSchema: getServiceDetailsInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => getServiceDetails(ctx, input),
  },
  listServiceCatalog: {
    name: "listServiceCatalog",
    description: "List active approved services (code, name, short description) for the current demo session.",
    operation: "read",
    permission: ToolPermission.READ_SERVICES,
    inputSchema: listServiceCatalogInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => listServiceCatalog(ctx, input),
  },
  calculateServiceQuote: {
    name: "calculateServiceQuote",
    description: "Calculate deterministic quote from approved catalogue and urgency surcharges.",
    operation: "read",
    permission: ToolPermission.READ_SERVICES,
    inputSchema: calculateServiceQuoteInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => calculateServiceQuote(ctx, input),
  },
  getAvailableSlots: {
    name: "getAvailableSlots",
    description:
      "List bookable slots. Required JSON fields: serviceId (uuid), fromDate and toDate (ISO datetime), address {line1,city,state,postalCode}.",
    operation: "read",
    permission: ToolPermission.READ_SCHEDULING,
    inputSchema: getAvailableSlotsInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => getAvailableSlots(ctx, input),
  },
  getEligibleTechnicians: {
    name: "getEligibleTechnicians",
    description:
      "Technicians qualified and available for a slot. Required: serviceId (uuid), slotStart and slotEnd (ISO datetimes).",
    operation: "read",
    permission: ToolPermission.READ_SCHEDULING,
    inputSchema: getEligibleTechniciansInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => getEligibleTechnicians(ctx, input),
  },
  rankEligibleTechnicians: {
    name: "rankEligibleTechnicians",
    description: "Rank technicians by workload (lower load preferred).",
    operation: "read",
    permission: ToolPermission.READ_SCHEDULING,
    inputSchema: rankEligibleTechniciansInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => rankEligibleTechnicians(ctx, input),
  },
  validateBooking: {
    name: "validateBooking",
    description:
      "Validate booking constraints without writing. Required: customerId, serviceId, technicianId, slotStart, slotEnd, quotedPriceCents, address, customerConfirmed (boolean).",
    operation: "read",
    permission: ToolPermission.READ_SCHEDULING,
    inputSchema: validateBookingInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => validateBooking(ctx, input),
  },
  createBooking: {
    name: "createBooking",
    description: "Create a confirmed appointment with idempotency.",
    operation: "write",
    permission: ToolPermission.WRITE_SCHEDULING,
    inputSchema: createBookingInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => createBooking(ctx, input),
  },
  getAffectedAppointments: {
    name: "getAffectedAppointments",
    description: "List appointments affected by technician unavailability.",
    operation: "read",
    permission: ToolPermission.READ_RECOVERY,
    inputSchema: getAffectedAppointmentsInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => getAffectedAppointments(ctx, input),
  },
  markTechnicianUnavailable: {
    name: "markTechnicianUnavailable",
    description: "Record a disruption and mark technician unavailable.",
    operation: "write",
    permission: ToolPermission.WRITE_RECOVERY,
    inputSchema: markTechnicianUnavailableInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => markTechnicianUnavailable(ctx, input),
  },
  generateRecoveryCandidates: {
    name: "generateRecoveryCandidates",
    description: "Propose reassignment candidates for affected appointments.",
    operation: "write",
    permission: ToolPermission.WRITE_RECOVERY,
    inputSchema: generateRecoveryCandidatesInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => generateRecoveryCandidates(ctx, input),
  },
  validateRecoveryPlan: {
    name: "validateRecoveryPlan",
    description: "Validate recovery plan including approval and conflicts.",
    operation: "read",
    permission: ToolPermission.READ_RECOVERY,
    inputSchema: validateRecoveryPlanInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => validateRecoveryPlan(ctx, input),
  },
  applyRecoveryPlan: {
    name: "applyRecoveryPlan",
    description: "Apply an approved recovery plan atomically per appointment.",
    operation: "write",
    permission: ToolPermission.WRITE_RECOVERY,
    inputSchema: applyRecoveryPlanInputSchema,
    requiresHumanApproval: true,
    execute: (ctx, input) => applyRecoveryPlan(ctx, input),
  },
  createNotification: {
    name: "createNotification",
    description: "Queue a simulated notification (no real SMS/email).",
    operation: "write",
    permission: ToolPermission.WRITE_NOTIFICATIONS,
    inputSchema: createNotificationInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => createNotification(ctx, input),
  },
  calculateBusinessImpact: {
    name: "calculateBusinessImpact",
    description: "Compute recovery impact metrics from persisted assignments.",
    operation: "read",
    permission: ToolPermission.READ_METRICS,
    inputSchema: calculateBusinessImpactInputSchema,
    requiresHumanApproval: false,
    execute: (ctx, input) => calculateBusinessImpact(ctx, input),
  },
} as const satisfies Record<string, RegisteredTool>;

export type ToolName = keyof typeof toolRegistry;

export const plannerAllowlist: ToolName[] = [
  "getBusinessPolicies",
  "validateServiceArea",
  "getServiceDetails",
  "calculateServiceQuote",
];

export const schedulingAllowlist: ToolName[] = [
  "getAvailableSlots",
  "getEligibleTechnicians",
  "rankEligibleTechnicians",
  "validateBooking",
  "createBooking",
];

export const recoveryAllowlist: ToolName[] = [
  "markTechnicianUnavailable",
  "getAffectedAppointments",
  "generateRecoveryCandidates",
  "validateRecoveryPlan",
  "applyRecoveryPlan",
  "calculateBusinessImpact",
  "createNotification",
];

export function isToolAllowedForAgent(agent: "planner" | "scheduling" | "recovery", tool: ToolName): boolean {
  const lists = { planner: plannerAllowlist, scheduling: schedulingAllowlist, recovery: recoveryAllowlist };
  return lists[agent].includes(tool);
}