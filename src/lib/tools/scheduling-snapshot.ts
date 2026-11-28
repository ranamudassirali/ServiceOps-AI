import type { ToolContext } from "@/lib/tools/context";
import {
  hasSchedulingConflict,
  slotWithinShift,
  technicianHasSkills,
} from "@/lib/tools/logic/scheduling";
import type {
  AppointmentRow,
  TechnicianRow,
  TechnicianShiftRow,
  TechnicianSkillRow,
} from "@/types/database";

const ACTIVE_APPOINTMENT_STATUSES = new Set(["scheduled", "confirmed", "in_progress"]);

export type SchedulingSnapshot = {
  technicians: TechnicianRow[];
  skillsByTech: Map<string, TechnicianSkillRow[]>;
  shiftsByTech: Map<string, TechnicianShiftRow[]>;
  appointmentsByTech: Map<string, AppointmentRow[]>;
};

export async function loadSchedulingSnapshot(ctx: ToolContext): Promise<SchedulingSnapshot> {
  const [{ data: techs }, { data: skills }, { data: shifts }, { data: appts }] = await Promise.all([
    ctx.client.from("technicians").select("*").eq("demo_session_id", ctx.demoSessionId).eq("status", "active"),
    ctx.client.from("technician_skills").select("*").eq("demo_session_id", ctx.demoSessionId),
    ctx.client.from("technician_shifts").select("*").eq("demo_session_id", ctx.demoSessionId),
    ctx.client
      .from("appointments")
      .select("id, technician_id, scheduled_start, scheduled_end, status")
      .eq("demo_session_id", ctx.demoSessionId)
      .in("status", [...ACTIVE_APPOINTMENT_STATUSES]),
  ]);

  const skillsByTech = new Map<string, TechnicianSkillRow[]>();
  for (const s of (skills ?? []) as TechnicianSkillRow[]) {
    const list = skillsByTech.get(s.technician_id) ?? [];
    list.push(s);
    skillsByTech.set(s.technician_id, list);
  }

  const shiftsByTech = new Map<string, TechnicianShiftRow[]>();
  for (const sh of (shifts ?? []) as TechnicianShiftRow[]) {
    const list = shiftsByTech.get(sh.technician_id) ?? [];
    list.push(sh);
    shiftsByTech.set(sh.technician_id, list);
  }

  const appointmentsByTech = new Map<string, AppointmentRow[]>();
  for (const a of (appts ?? []) as AppointmentRow[]) {
    const list = appointmentsByTech.get(a.technician_id) ?? [];
    list.push(a);
    appointmentsByTech.set(a.technician_id, list);
  }

  return {
    technicians: (techs ?? []) as TechnicianRow[],
    skillsByTech,
    shiftsByTech,
    appointmentsByTech,
  };
}

export function filterEligibleTechniciansFromSnapshot(
  snapshot: SchedulingSnapshot,
  params: {
    requiredSkills: string[];
    slotStart: Date;
    slotEnd: Date;
  },
): TechnicianRow[] {
  const eligible: TechnicianRow[] = [];
  for (const tech of snapshot.technicians) {
    const techSkills = snapshot.skillsByTech.get(tech.id) ?? [];
    if (!technicianHasSkills(techSkills, params.requiredSkills)) continue;

    const shifts = snapshot.shiftsByTech.get(tech.id) ?? [];
    if (!slotWithinShift(params.slotStart, params.slotEnd, shifts)) continue;

    const appts = snapshot.appointmentsByTech.get(tech.id) ?? [];
    if (hasSchedulingConflict(params.slotStart, params.slotEnd, appts)) continue;

    eligible.push(tech);
  }
  return eligible;
}

export function workloadScoresFromSnapshot(
  snapshot: SchedulingSnapshot,
  technicianIds: string[],
): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const id of technicianIds) {
    const count = (snapshot.appointmentsByTech.get(id) ?? []).length;
    scores[id] = 100 - count * 5;
  }
  return scores;
}