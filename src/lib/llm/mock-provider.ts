import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { ProviderCompletionRequest, ProviderCompletionResult } from "@/lib/llm/types";
import type { LlmProviderContext } from "@/lib/llm/provider";
import {
  detectDemoScenario,
  type DemoScenarioId,
} from "@/lib/workflows/demo-scenarios";
import {
  extractRequestGrounding,
  parseDemoAccountContextBlock,
  resolveGroundedCustomerEmail,
  resolveGroundedServiceCode,
} from "@/lib/workflows/request-grounding";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";

const MOCK_CATALOG: CompactServiceCatalogEntry[] = [
  { code: "AC_DIAG", name: "AC diagnostic visit", description: "AC diagnostic visit", tier: "standard", skills: ["ac_diagnostic"], requiresEstimate: false },
  { code: "AC_PM", name: "AC preventive maintenance", description: "AC preventive maintenance", tier: "standard", skills: ["ac_maintenance"], requiresEstimate: false },
  { code: "HEAT_DIAG", name: "Heating diagnostic visit", description: "Heating diagnostic visit", tier: "standard", skills: ["heating_diagnostic"], requiresEstimate: false },
  { code: "DUCT_CLEAN", name: "Duct cleaning service", description: "Duct cleaning service", tier: "standard", skills: ["duct"], requiresEstimate: false },
  { code: "COMM_INSP", name: "Commercial HVAC inspection", description: "Commercial HVAC inspection", tier: "priority", skills: ["commercial_hvac"], requiresEstimate: false },
  { code: "COMPLEX_REPAIR", name: "Complex system repair (estimate required)", description: "Estimate required", tier: "standard", skills: ["master_repair"], requiresEstimate: true },
];

function lastUserText(messages: ChatCompletionMessageParam[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role === "user" && typeof m.content === "string") {
      return m.content;
    }
  }
  return "";
}

function hasPendingToolResults(messages: ChatCompletionMessageParam[]): boolean {
  return messages.some((m) => m.role === "tool");
}

function jsonContent(payload: unknown): string {
  return JSON.stringify(payload);
}

export function completeWithMockProvider(
  ctx: LlmProviderContext,
  request: ProviderCompletionRequest,
): ProviderCompletionResult {
  const scenario = (ctx.scenarioHint as DemoScenarioId | undefined) ?? detectDemoScenario(lastUserText(request.messages));
  const role = ctx.agentRole;
  const afterTools = hasPendingToolResults(request.messages);

  const usage = {
    promptTokens: 120,
    completionTokens: 80,
    totalTokens: 200,
    estimated: true as const,
  };

  if (role === "planner") {
    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          workflow: "booking_preparation",
          actionId: scenario === "insufficient_info"
            ? "clarify_first"
            : scenario === "safety_hazard"
              ? "safety_review"
              : "booking_standard",
          objective: "Prepare validated booking proposal",
          nextAgents: ["intake", "triage", "supervisor"],
        }),
      },
    };
  }

  if (role === "intake") {
    if (scenario === "insufficient_info" && !afterTools) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "stop",
        usage,
        message: {
          role: "assistant",
          content: jsonContent({
            status: "needs_clarification",
            missingFields: ["customerEmailOrPhone", "serviceAddress", "postalCode"],
            clarificationMessage:
              "Please share your email or phone, service address, and when you would like the visit.",
            extracted: {
              problemDescription: lastUserText(request.messages),
            },
          }),
        },
      };
    }

    if (!afterTools && request.tools?.some((t) => toolName(t) === "findCustomer")) {
      const userText = lastUserText(request.messages);
      const grounding = extractRequestGrounding(userText, MOCK_CATALOG);
      const email = resolveGroundedCustomerEmail(grounding) ?? "customer1@demo-texascomfort.example";
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "tool_calls",
        usage,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "mock_tc_find_customer",
              type: "function",
              function: {
                name: "findCustomer",
                arguments: JSON.stringify({ email }),
              },
            },
          ],
        },
      };
    }

    if (!afterTools && request.tools?.some((t) => toolName(t) === "validateServiceArea")) {
      const userText = lastUserText(request.messages);
      const address = mockAddressFromRequest(userText);
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "tool_calls",
        usage,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "mock_tc_validate_area",
              type: "function",
              function: {
                name: "validateServiceArea",
                arguments: JSON.stringify({ address }),
              },
            },
          ],
        },
      };
    }

    const userText = lastUserText(request.messages);
    const grounding = extractRequestGrounding(userText, MOCK_CATALOG);
  const email = resolveGroundedCustomerEmail(grounding) ?? "customer1@demo-texascomfort.example";
  const address = mockAddressFromRequest(userText);

    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          status: "complete",
          customerRef: email,
          problemDescription: extractProblem(userText),
          preferredWindow: scenario === "no_qualified_tech"
            ? { dateIso: "2099-12-01", timePreference: "early morning" }
            : { dateIso: "relative:next_week", timePreference: "morning" },
          address,
          missingFields: [],
        }),
      },
    };
  }

  if (role === "triage") {
    const triageUserText = lastUserText(request.messages);
    const triageGrounding = extractRequestGrounding(triageUserText, MOCK_CATALOG);
    const serviceCode =
      resolveGroundedServiceCode(triageGrounding, MOCK_CATALOG) ??
      (scenario === "supervisor_reject_fixture" ? "DUCT_CLEAN" : "AC_DIAG");

    if (!afterTools && request.tools?.some((t) => toolName(t) === "getServiceDetails")) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "tool_calls",
        usage,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "mock_tc_service_details",
              type: "function",
              function: {
                name: "getServiceDetails",
                arguments: JSON.stringify({ serviceCode }),
              },
            },
          ],
        },
      };
    }

    if (!afterTools && request.tools?.some((t) => toolName(t) === "getBusinessPolicies")) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "tool_calls",
        usage,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "mock_tc_policies",
              type: "function",
              function: {
                name: "getBusinessPolicies",
                arguments: JSON.stringify({}),
              },
            },
          ],
        },
      };
    }

    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          serviceCode,
          urgency: scenario === "safety_hazard" ? "emergency" : "normal",
          priorityTier: "standard",
          requiredSkills: ["ac_diagnostic"],
          safetyFlags: scenario === "safety_hazard" ? ["potential_hazard_reported"] : [],
          decisionSummary:
            scenario === "ac_booking" || scenario === "no_qualified_tech"
              ? "Standard AC cooling diagnostic visit recommended."
              : "Classify based on reported symptoms.",
          policyKeys: ["technician_qualification", "pricing_rules"],
        }),
      },
    };
  }

  if (role === "supervisor") {
    const supervisorBody = lastUserText(request.messages);
  const firstReview =
    scenario === "supervisor_reject_fixture" &&
    supervisorBody.includes('"priorRejections":[]') &&
    !supervisorBody.includes('"decision": "reject"');

  if (firstReview && !afterTools) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "stop",
        usage,
        message: {
          role: "assistant",
          content: jsonContent({
            decision: "reject",
            summary: "Proposed service does not match the reported issue.",
            findings: [
              { code: "SERVICE_MISMATCH", message: "Duct cleaning selected for AC cooling complaint." },
            ],
            conflicts: ["serviceCode"],
            requiredCorrections: ["Use AC diagnostic service for cooling complaints."],
          }),
        },
      };
    }

    if (
      !afterTools &&
      supervisorBody.includes('"proposal"') &&
      scenario !== "supervisor_reject_fixture" &&
      scenario !== "no_qualified_tech"
    ) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "stop",
        usage,
        message: {
          role: "assistant",
          content: jsonContent({
            decision: "accept",
            summary: "Proposal aligns with customer needs and catalogue pricing.",
            findings: [],
            conflicts: [],
            requiredCorrections: [],
          }),
        },
      };
    }

    if (!afterTools && request.tools?.some((t) => toolName(t) === "validateBooking")) {
      return {
        executionMode: "mock",
        model: request.model,
        simulated: true,
        finishReason: "tool_calls",
        usage,
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "mock_tc_validate_booking",
              type: "function",
              function: {
                name: "validateBooking",
                arguments: JSON.stringify({
                  customerId: "00000000-0000-4000-8000-000000000001",
                  serviceId: "00000000-0000-4000-8000-000000000002",
                  technicianId: "00000000-0000-4000-8000-000000000003",
                  slotStart: new Date().toISOString(),
                  slotEnd: new Date(Date.now() + 3_600_000).toISOString(),
                  quotedPriceCents: 8900,
                  address: {
                    line1: "101 Main Street",
                    city: "Dallas",
                    state: "TX",
                    postalCode: "75201",
                  },
                }),
              },
            },
          ],
        },
      };
    }

    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          decision: scenario === "no_qualified_tech" ? "escalate" : "accept",
          summary:
            scenario === "no_qualified_tech"
              ? "No qualified technician available for requested window."
              : "Proposal aligns with customer needs and catalogue pricing.",
          findings: [],
          conflicts: [],
          requiredCorrections: [],
        }),
      },
    };
  }

  if (role === "impact_analysis") {
    const body = lastUserText(request.messages);
    const countMatch = body.match(/"affectedCount":(\d+)/);
    const count = countMatch ? Number(countMatch[1]) : 0;
    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          riskSummary: `${count} upcoming job(s) overlap the disruption window; prioritize urgent visits.`,
          prioritizationNotes: ["Confirm in-progress jobs with dispatcher.", "Minimize customer delay on priority tier."],
        }),
      },
    };
  }

  if (role === "recovery_planner") {
    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          recommendedStrategyId: "customer_first",
          rationale: "Customer-first preserves SLA on urgent visits with acceptable delay trade-offs.",
          tradeoffs: ["May leave some lower-value slots unresolved if capacity is tight."],
          unresolvedRisks: [],
        }),
      },
    };
  }

  if (role === "recovery_supervisor") {
    const accept = lastUserText(request.messages).includes('"validationPassed":true');
    return {
      executionMode: "mock",
      model: request.model,
      simulated: true,
      finishReason: "stop",
      usage,
      message: {
        role: "assistant",
        content: jsonContent({
          decision: accept ? "accept" : "reject",
          summary: accept ? "Deterministic checks passed." : "Deterministic validation failed.",
          findings: accept ? [] : [{ code: "VALIDATION", message: "See deterministic findings." }],
        }),
      },
    };
  }

  return {
    executionMode: "mock",
    model: request.model,
    simulated: true,
    finishReason: "stop",
    usage,
    message: {
      role: "assistant",
      content: jsonContent({ summary: "Mock agent completion." }),
    },
  };
}

function toolName(tool: NonNullable<ProviderCompletionRequest["tools"]>[number]): string | undefined {
  return tool.type === "function" ? tool.function.name : undefined;
}

function extractProblem(message: string): string {
  const cleaned = message.replace(/\[TEST:[^\]]+\]/gi, "").trim();
  return cleaned || "HVAC service requested";
}

function mockAddressFromRequest(message: string): {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
} {
  const { addressLine1: demoLine, email } = parseDemoAccountContextBlock(message);
  const grounding = extractRequestGrounding(message, MOCK_CATALOG);
  const resolvedEmail = resolveGroundedCustomerEmail(grounding) ?? email;
  const streetMatch = message.match(/\b(\d{2,4}\s+[\w\s]+(?:Street|St|Lane|Drive|Dr|Avenue|Ave)\b[^,\n]*)/i);
  if (streetMatch) {
    const line1 = streetMatch[1]!.trim();
    const zipMatch = message.match(/\b(75\d{3})\b/);
    return {
      line1,
      city: /plano/i.test(message) ? "Plano" : "Dallas",
      state: "TX",
      postalCode: zipMatch?.[1] ?? "75201",
    };
  }
  if (demoLine) {
    const zip = /plano/i.test(message) ? "75001" : "75201";
    return {
      line1: demoLine.split(",")[0]!.trim(),
      city: /plano/i.test(message) ? "Plano" : "Dallas",
      state: "TX",
      postalCode: zip,
    };
  }
  const numMatch = resolvedEmail?.match(/customer(\d{1,2})@/i);
  const n = numMatch ? Number(numMatch[1]) : 1;
  return {
    line1: `${100 + n} Main Street`,
    city: n % 3 === 0 ? "Plano" : "Dallas",
    state: "TX",
    postalCode: n % 2 === 0 ? "75201" : "75001",
  };
}