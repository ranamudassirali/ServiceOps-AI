import { describe, expect, it } from "vitest";
import {
  appointmentsOverlap,
  hasSchedulingConflict,
  technicianHasSkills,
} from "@/lib/tools/logic/scheduling";
import type { TechnicianSkillRow } from "@/types/database";

describe("technicianHasSkills", () => {
  const skills: TechnicianSkillRow[] = [
    {
      id: "1",
      demo_session_id: "s",
      technician_id: "t",
      skill_code: "ac_diagnostic",
      certification_level: "standard",
      created_at: "",
    },
  ];

  it("matches when all required skills present", () => {
    expect(technicianHasSkills(skills, ["ac_diagnostic"])).toBe(true);
  });

  it("fails when skill missing", () => {
    expect(technicianHasSkills(skills, ["commercial_hvac"])).toBe(false);
  });
});

describe("scheduling conflicts", () => {
  it("detects overlapping intervals", () => {
    const a0 = new Date("2025-12-01T15:00:00Z");
    const a1 = new Date("2025-12-01T16:00:00Z");
    const b0 = new Date("2025-12-01T15:30:00Z");
    const b1 = new Date("2025-12-01T17:00:00Z");
    expect(appointmentsOverlap(a0, a1, b0, b1)).toBe(true);
  });

  it("ignores cancelled appointments", () => {
    const start = new Date("2025-12-01T15:00:00Z");
    const end = new Date("2025-12-01T16:00:00Z");
    const conflict = hasSchedulingConflict(start, end, [
      {
        scheduled_start: "2025-12-01T15:30:00Z",
        scheduled_end: "2025-12-01T16:30:00Z",
        status: "cancelled",
      },
    ]);
    expect(conflict).toBe(false);
  });
});