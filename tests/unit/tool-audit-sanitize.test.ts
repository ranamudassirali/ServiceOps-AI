import { describe, expect, it } from "vitest";
import { sanitizeToolAuditForStorage } from "@/lib/workflows/tool-audit-sanitize";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";

describe("sanitizeToolAuditForStorage", () => {
  it("truncates large getAvailableSlots payloads", () => {
    const audit: ToolExecutionAudit = {
      toolName: "getAvailableSlots",
      success: true,
      durationMs: 12,
      inputHash: "abc",
      inputJson: {},
      resultJson: {
        slots: Array.from({ length: 20 }, (_, i) => ({
          start: `2026-12-0${(i % 9) + 1}T14:00:00.000Z`,
          end: `2026-12-0${(i % 9) + 1}T15:00:00.000Z`,
          technicianIds: ["t1", "t2"],
        })),
      },
      invokedBy: "orchestrator",
      phase: "proposal_assembly",
    };
    const stored = sanitizeToolAuditForStorage(audit);
    expect(JSON.stringify(stored.resultJson).length).toBeLessThan(JSON.stringify(audit.resultJson).length);
    expect((stored.resultJson as { totalSlotsFound: number }).totalSlotsFound).toBe(20);
  });

  it("produces JSON-serializable output", () => {
    const audit: ToolExecutionAudit = {
      toolName: "getEligibleTechnicians",
      success: true,
      durationMs: 5,
      inputHash: "x",
      inputJson: {},
      resultJson: [{ id: "1", full_name: "Tech", employee_code: "TCH-01" }],
    };
    expect(() => JSON.stringify(sanitizeToolAuditForStorage(audit))).not.toThrow();
  });
});