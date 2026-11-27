import { describe, expect, it } from "vitest";
import {
  calculateImpactFromAssignments,
  validateRecoveryAssignments,
} from "@/lib/tools/logic/recovery";

describe("validateRecoveryAssignments", () => {
  it("rejects apply without approval", () => {
    const result = validateRecoveryAssignments(
      [
        {
          appointmentId: "a1",
          fromTechnicianId: "t1",
          toTechnicianId: "t2",
          unresolved: false,
        },
      ],
      false,
    );
    expect(result.valid).toBe(false);
  });

  it("rejects unresolved with reassignment", () => {
    const result = validateRecoveryAssignments(
      [
        {
          appointmentId: "a1",
          fromTechnicianId: "t1",
          toTechnicianId: "t2",
          unresolved: true,
        },
      ],
      true,
    );
    expect(result.valid).toBe(false);
  });
});

describe("calculateImpactFromAssignments", () => {
  it("computes retained revenue and unresolved counts", () => {
    const impact = calculateImpactFromAssignments(
      [
        { id: "a1", quoted_price_cents: 8900 },
        { id: "a2", quoted_price_cents: 14900 },
      ],
      [
        {
          appointmentId: "a1",
          fromTechnicianId: "x",
          toTechnicianId: "y",
          unresolved: false,
          newStart: "2025-12-02T10:00:00Z",
        },
        {
          appointmentId: "a2",
          fromTechnicianId: "x",
          toTechnicianId: null,
          unresolved: true,
        },
      ],
    );
    expect(impact.jobsReassigned).toBe(1);
    expect(impact.unresolvedJobs).toBe(1);
    expect(impact.scheduledRevenueRetainedCents).toBe(8900);
  });
});