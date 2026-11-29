import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { augmentCustomerRequestWithDemoProfile } from "@/lib/customer/request-augment";
import { jsonFromBookingWorkflowResult } from "@/lib/http/booking-workflow-response";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";
import {
  runBookingPreparationWorkflow,
  startBookingInputSchema,
} from "@/lib/workflows/booking-preparation";
import {
  loadCompactServiceCatalogWithAudit,
  resolveServiceCodeAgainstCatalog,
} from "@/lib/workflows/service-catalog";
import type { ToolContext } from "@/lib/tools/context";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { SecurityControlError } from "@/lib/security/security-rpc";

/** Customer self-service portal booking — binds server-validated demo identity only. */
export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    await assertApiRateLimit(
      client,
      `customer_booking_prepare:${scope.demoSessionId}`,
      API_RATE_LIMITS.bookingPreparePerSession10m,
    );

    let portalCustomer;
    try {
      portalCustomer = await requirePortalCustomerFromCookie(client, scope.demoSessionId);
    } catch (err) {
      if (err instanceof PortalCustomerRequiredError) {
        return apiError(401, err.code, err.message);
      }
      throw err;
    }

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = startBookingInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    let structuredServiceCode: string | undefined;
    if (parsed.data.serviceCode) {
      const toolCtx: ToolContext = {
        client,
        demoSessionId: scope.demoSessionId,
        sessionToken: scope.sessionToken,
      };
      const { entries } = await loadCompactServiceCatalogWithAudit(toolCtx, "portal_service_hint");
      const resolved = resolveServiceCodeAgainstCatalog(parsed.data.serviceCode, entries);
      if (!resolved.ok) {
        return apiError(400, "INVALID_SERVICE", "Service code is not in the current demo catalogue.");
      }
      structuredServiceCode = resolved.code;
    }

    const workflowInput = {
      customerRequest: augmentCustomerRequestWithDemoProfile(portalCustomer, parsed.data.customerRequest),
      idempotencyKey: parsed.data.idempotencyKey,
    };

    try {
      const result = await runBookingPreparationWorkflow(client, scope, workflowInput, {
        portalCustomerId: portalCustomer.id,
        bookingChannel: "customer_portal",
        structuredServiceCode,
      });
      return NextResponse.json(jsonFromBookingWorkflowResult(result, false));
    } catch (err) {
      if (err instanceof AgentParseError) {
        return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, {
          category: err.diagnostics.category,
          workflowRunId: err.diagnostics.workflowRunId,
        });
      }
      if (err instanceof SecurityControlError) {
        return mapThrownError(err);
      }
      const message = err instanceof Error ? err.message : "Workflow failed";
      if (message === "ACTIVE_WORKFLOW_EXISTS" || message.includes("WORKFLOW_BUSY")) {
        return apiError(409, "ACTIVE_WORKFLOW_EXISTS", message);
      }
      return apiError(500, "WORKFLOW_FAILED", "Workflow preparation failed.");
    }
  });
}