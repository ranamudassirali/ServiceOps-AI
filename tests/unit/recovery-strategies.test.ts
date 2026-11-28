import { describe, expect, it } from "vitest";
import { buildRecoveryStrategyPlans } from "@/lib/tools/logic/recovery-strategies";
import type { SchedulingSnapshot } from "@/lib/tools/scheduling-snapshot";
import type { AppointmentRow, ServiceRow, TechnicianRow } from "@/types/database";

function mockSnapshot(techB: string): SchedulingSnapshot {
  const techA = "00000000-0000-4000-8000-0000000000a1";
  const technicians: TechnicianRow[] = [
    {
      id: techA,
      demo_session_id: "s",
      employee_code: "T1",
      full_name: "A",
      email: "a@x",
      phone: "1",
      status: "active",
      max_daily_jobs: 8,
      home_zone: null,
      created_at: "",
      updated_at: "",
    },
    {
      id: techB,
      demo_session_id: "s",
      employee_code: "T2",
      full_name: "B",
      email: "b@x",
      phone: "2",
      status: "active",
      max_daily_jobs: 8,
      home_zone: null,
      created_at: "",
      updated_at: "",
    },
  ];
  return {
    technicians,
    skillsByTech: new Map([
      [techA, [{ id: "1", demo_session_id: "s", technician_id: techA, skill_code: "ac_diagnostic", certification_level: "standard", created_at: "" }]],
      [techB, [{ id: "2", demo_session_id: "s", technician_id: techB, skill_code: "ac_diagnostic", certification_level: "standard", created_at: "" }]],
    ]),
    shiftsByTech: new Map([
      [
        techA,
        [{ id: "s1", demo_session_id: "s", technician_id: techA, day_of_week: 2, shift_start_local: "08:00:00", shift_end_local: "18:00:00", effective_from: null, effective_to: null, created_at: "" }],
      ],
      [
        techB,
        [{ id: "s2", demo_session_id: "s", technician_id: techB, day_of_week: 2, shift_start_local: "08:00:00", shift_end_local: "18:00:00", effective_from: null, effective_to: null, created_at: "" }],
      ],
    ]),
    appointmentsByTech: new Map([[techA, []], [techB, []]]),
  };
}

describe("buildRecoveryStrategyPlans", () => {
  it("generates three strategy variants with bounded assignments", () => {
    const techA = "00000000-0000-4000-8000-0000000000a1";
    const techB = "00000000-0000-4000-8000-0000000000b2";
    const start = new Date("2026-12-01T15:00:00.000Z");
    const end = new Date("2026-12-01T16:30:00.000Z");
    const service: ServiceRow = {
      id: "svc",
      demo_session_id: "s",
      code: "AC_DIAG",
      name: "Diag",
      description: null,
      base_price_cents: 8900,
      duration_minutes: 90,
      required_skills: ["ac_diagnostic"],
      priority_tier: "standard",
      requires_estimate: false,
      active: true,
      created_at: "",
      updated_at: "",
    };
    const appt: AppointmentRow = {
      id: "appt-1",
      demo_session_id: "s",
      service_request_id: null,
      customer_id: "cust",
      technician_id: techA,
      service_id: service.id,
      status: "scheduled",
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      quoted_price_cents: 8900,
      address_json: { line1: "1", city: "Dallas", state: "TX", postalCode: "75201" },
      idempotency_key: null,
      created_at: "",
      updated_at: "",
    };

    const plans = buildRecoveryStrategyPlans({
      disruptionId: "dis",
      disruptedTechnicianId: techA,
      affected: [
        {
          appointment: appt,
          service,
          customerName: "Test",
          urgency: "normal",
          requiresHuman: false,
        },
      ],
      snapshot: mockSnapshot(techB),
      activeDisruptionTechIds: new Set([techA]),
      referenceDate: new Date("2026-11-01T00:00:00.000Z"),
    });

    expect(plans).toHaveLength(3);
    expect(plans[0]!.assignments[0]!.toTechnicianId).toBe(techB);
    expect(plans[0]!.metrics.affectedCount).toBe(1);
  });

  it("marks in-progress appointments unresolved", () => {
    const techA = "00000000-0000-4000-8000-0000000000a1";
    const techB = "00000000-0000-4000-8000-0000000000b2";
    const start = new Date("2026-12-01T15:00:00.000Z");
    const end = new Date("2026-12-01T16:30:00.000Z");
    const service: ServiceRow = {
      id: "svc",
      demo_session_id: "s",
      code: "AC_DIAG",
      name: "Diag",
      description: null,
      base_price_cents: 8900,
      duration_minutes: 90,
      required_skills: [],
      priority_tier: "standard",
      requires_estimate: false,
      active: true,
      created_at: "",
      updated_at: "",
    };
    const appt: AppointmentRow = {
      id: "appt-2",
      demo_session_id: "s",
      service_request_id: null,
      customer_id: "cust",
      technician_id: techA,
      service_id: service.id,
      status: "in_progress",
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      quoted_price_cents: 8900,
      address_json: { line1: "1", city: "Dallas", state: "TX", postalCode: "75201" },
      idempotency_key: null,
      created_at: "",
      updated_at: "",
    };

    const plans = buildRecoveryStrategyPlans({
      disruptionId: "dis",
      disruptedTechnicianId: techA,
      affected: [{ appointment: appt, service, customerName: "X", urgency: "normal", requiresHuman: true }],
      snapshot: mockSnapshot(techB),
      activeDisruptionTechIds: new Set([techA]),
      referenceDate: new Date("2026-11-01T00:00:00.000Z"),
    });

    expect(plans[0]!.assignments[0]!.unresolved).toBe(true);
    expect(plans[0]!.metrics.inProgressFlagged).toBe(1);
  });
});