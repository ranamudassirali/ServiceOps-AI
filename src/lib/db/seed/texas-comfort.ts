import type { DatabaseClient } from "@/lib/db/client";
import { defaultTexasComfortServiceArea } from "@/lib/tools/logic/service-area";

const BUSINESS_NAME = "Texas Comfort HVAC";

/** Expected row counts after a successful seed (integration verification). */
export const TEXAS_COMFORT_SEED_EXPECTATIONS = {
  businesses: 1,
  technicians: 12,
  customers: 30,
  services: 10,
  policies: 10,
  appointments: 40,
} as const;

const SERVICES = [
  { code: "AC_DIAG", name: "AC diagnostic visit", cents: 8900, duration: 60, skills: ["ac_diagnostic"], tier: "standard" as const },
  { code: "AC_PM", name: "AC preventive maintenance", cents: 14900, duration: 90, skills: ["ac_maintenance"], tier: "standard" as const },
  { code: "HEAT_DIAG", name: "Heating diagnostic visit", cents: 9900, duration: 60, skills: ["heating_diagnostic"], tier: "standard" as const },
  { code: "THERM_INSTALL", name: "Thermostat installation labor", cents: 12000, duration: 75, skills: ["controls"], tier: "standard" as const },
  { code: "EMERG_DIAG", name: "Emergency diagnostic visit", cents: 16400, duration: 75, skills: ["ac_diagnostic", "heating_diagnostic"], tier: "emergency" as const },
  { code: "AC_CONSULT", name: "AC installation consultation", cents: 7900, duration: 45, skills: ["commercial_hvac"], tier: "priority" as const },
  { code: "COMM_INSP", name: "Commercial HVAC inspection", cents: 24900, duration: 120, skills: ["commercial_hvac"], tier: "priority" as const },
  { code: "DUCT_CLEAN", name: "Duct cleaning service", cents: 19900, duration: 150, skills: ["duct"], tier: "standard" as const },
  { code: "IAQ_TEST", name: "Indoor air quality test", cents: 12900, duration: 60, skills: ["iaq"], tier: "standard" as const },
  { code: "COMPLEX_REPAIR", name: "Complex system repair (estimate required)", cents: 0, duration: 120, skills: ["master_repair"], tier: "standard" as const, estimate: true },
];

const POLICIES = [
  { key: "service_coverage", title: "Service coverage", json: { description: "Dallas–Fort Worth metro within 45 miles of downtown Dallas." } },
  { key: "business_hours", title: "Business hours", json: { weekday: "07:00-19:00", saturday: "08:00-16:00", sunday: "emergency_only" } },
  { key: "technician_qualification", title: "Technician qualification", json: { rule: "Technician must hold all required_skills for the service." } },
  { key: "max_workload", title: "Maximum technician workload", json: { maxDailyJobs: 6 } },
  { key: "pricing_rules", title: "Pricing and surcharges", json: { highUrgencyCents: 1500, emergencyUrgencyCents: 3500, noAgentInventedPricing: true } },
  { key: "customer_confirmation", title: "Customer confirmation", json: { requiredBeforeBooking: true } },
  { key: "emergency_escalation", title: "Emergency and safety escalation", json: { gasLeak: "escalate_dispatch", carbonMonoxide: "escalate_911_script" } },
  { key: "conflict_prevention", title: "Appointment conflict prevention", json: { overlap: "disallowed_for_active_statuses" } },
  { key: "recovery_approval", title: "Human approval before disruptive schedule changes", json: { required: true } },
  { key: "priority_rules", title: "Customer urgency priority", json: { rule: "urgency_over_revenue_maximization" } },
];

const TECHNICIANS = [
  { code: "TCH-01", name: "Jordan Ellis", email: "jordan.ellis@demo-texascomfort.example", phone: "+1-555-0101", zone: "north", skills: ["ac_diagnostic", "ac_maintenance"] },
  { code: "TCH-02", name: "Sam Nguyen", email: "sam.nguyen@demo-texascomfort.example", phone: "+1-555-0102", zone: "east", skills: ["heating_diagnostic", "controls"] },
  { code: "TCH-03", name: "Avery Brooks", email: "avery.brooks@demo-texascomfort.example", phone: "+1-555-0103", zone: "central", skills: ["ac_diagnostic", "heating_diagnostic", "controls"] },
  { code: "TCH-04", name: "Casey Ortiz", email: "casey.ortiz@demo-texascomfort.example", phone: "+1-555-0104", zone: "south", skills: ["ac_maintenance", "duct"] },
  { code: "TCH-05", name: "Riley Chen", email: "riley.chen@demo-texascomfort.example", phone: "+1-555-0105", zone: "west", skills: ["commercial_hvac", "iaq"] },
  { code: "TCH-06", name: "Morgan Patel", email: "morgan.patel@demo-texascomfort.example", phone: "+1-555-0106", zone: "north", skills: ["ac_diagnostic", "iaq"] },
  { code: "TCH-07", name: "Marcus Rivera", email: "marcus.rivera@demo-texascomfort.example", phone: "+1-555-0107", zone: "central", skills: ["ac_diagnostic", "ac_maintenance", "heating_diagnostic"] },
  { code: "TCH-08", name: "Taylor Wright", email: "taylor.wright@demo-texascomfort.example", phone: "+1-555-0108", zone: "east", skills: ["duct", "ac_maintenance"] },
  { code: "TCH-09", name: "Jamie Foster", email: "jamie.foster@demo-texascomfort.example", phone: "+1-555-0109", zone: "south", skills: ["controls", "heating_diagnostic"] },
  { code: "TCH-10", name: "Alex Kim", email: "alex.kim@demo-texascomfort.example", phone: "+1-555-0110", zone: "west", skills: ["commercial_hvac", "master_repair"] },
  { code: "TCH-11", name: "Drew Martinez", email: "drew.martinez@demo-texascomfort.example", phone: "+1-555-0111", zone: "central", skills: ["ac_diagnostic", "duct"] },
  { code: "TCH-12", name: "Quinn Adams", email: "quinn.adams@demo-texascomfort.example", phone: "+1-555-0112", zone: "north", skills: ["heating_diagnostic", "ac_maintenance", "iaq"] },
];

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function atChicagoMorning(base: Date, dayOffset: number, hour: number, minutes: number): Date {
  const d = addDays(base, dayOffset);
  const label = d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const iso = `${label}T${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00-06:00`;
  return new Date(iso);
}

export async function seedTexasComfortHvac(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<void> {
  const sessionStart = new Date();

  const { error: bizErr } = await client.from("businesses").insert({
    demo_session_id: demoSessionId,
    name: BUSINESS_NAME,
    timezone: "America/Chicago",
    service_area_json: defaultTexasComfortServiceArea(),
  });
  if (bizErr) throw new Error(`seed business: ${bizErr.message}`);

  const { data: serviceRows, error: svcErr } = await client
    .from("services")
    .insert(
      SERVICES.map((s) => ({
        demo_session_id: demoSessionId,
        code: s.code,
        name: s.name,
        description: `Fictional demo service — ${s.name}`,
        base_price_cents: s.cents,
        duration_minutes: s.duration,
        required_skills: s.skills,
        priority_tier: s.tier,
        requires_estimate: s.estimate ?? false,
      })),
    )
    .select("id, code, duration_minutes, base_price_cents");
  if (svcErr || !serviceRows) throw new Error(`seed services: ${svcErr?.message}`);

  const { error: polErr } = await client.from("business_policies").insert(
    POLICIES.map((p) => ({
      demo_session_id: demoSessionId,
      policy_key: p.key,
      title: p.title,
      policy_json: p.json,
    })),
  );
  if (polErr) throw new Error(`seed policies: ${polErr.message}`);

  const techPayload = TECHNICIANS.map((t) => ({
    demo_session_id: demoSessionId,
    employee_code: t.code,
    full_name: t.name,
    email: t.email,
    phone: t.phone,
    status: "active",
    home_zone: t.zone,
  }));

  const { data: techRows, error: techErr } = await client
    .from("technicians")
    .insert(techPayload)
    .select("id, employee_code");
  if (techErr || !techRows) throw new Error(`seed technicians: ${techErr?.message}`);

  const techByCode = new Map(techRows.map((t) => [t.employee_code, t.id]));

  const skillRows = TECHNICIANS.flatMap((t) =>
    t.skills.map((skill) => ({
      demo_session_id: demoSessionId,
      technician_id: techByCode.get(t.code)!,
      skill_code: skill,
      certification_level: skill === "master_repair" || skill === "commercial_hvac" ? "advanced" : "standard",
    })),
  );
  const { error: skillErr } = await client.from("technician_skills").insert(skillRows);
  if (skillErr) throw new Error(`seed skills: ${skillErr.message}`);

  const shiftRows = techRows.flatMap((t) =>
    [1, 2, 3, 4, 5, 6].map((dow) => ({
      demo_session_id: demoSessionId,
      technician_id: t.id,
      day_of_week: dow % 7,
      shift_start_local: dow === 6 ? "08:00:00" : "07:00:00",
      shift_end_local: dow === 6 ? "16:00:00" : "19:00:00",
    })),
  );
  const { error: shiftErr } = await client.from("technician_shifts").insert(shiftRows);
  if (shiftErr) throw new Error(`seed shifts: ${shiftErr.message}`);

  const customers = Array.from({ length: 30 }, (_, i) => {
    const n = i + 1;
    const zip = n % 2 === 0 ? "75201" : "75001";
    return {
      demo_session_id: demoSessionId,
      external_ref: `CUST-${String(n).padStart(3, "0")}`,
      full_name: `Demo Customer ${n}`,
      email: `customer${n}@demo-texascomfort.example`,
      phone: `+1-555-2${String(n).padStart(3, "0")}`,
      address_line1: `${100 + n} Main Street`,
      city: n % 3 === 0 ? "Plano" : "Dallas",
      state: "TX",
      postal_code: zip,
      latitude: 32.78 + n * 0.001,
      longitude: -96.8 - n * 0.001,
    };
  });

  const { data: customerRows, error: custErr } = await client
    .from("customers")
    .insert(customers)
    .select("id, email");
  if (custErr || !customerRows) throw new Error(`seed customers: ${custErr?.message}`);

  const serviceByCode = new Map(serviceRows.map((s) => [s.code, s]));

  const appointments: Record<string, unknown>[] = [];
  const techSlotCursor = new Map<string, number>();

  const scheduleAppointment = (
    techCode: string,
    custIdx: number,
    svcCode: string,
    dayOffset: number,
    baseHour: number,
    idx: number,
  ) => {
    const svc = serviceByCode.get(svcCode);
    if (!svc) return;
    const hour = baseHour + (techSlotCursor.get(techCode) ?? 0);
    techSlotCursor.set(techCode, (techSlotCursor.get(techCode) ?? 0) + 2);
    const start = atChicagoMorning(sessionStart, dayOffset, Math.min(hour, 17), 0);
    const end = new Date(start.getTime() + svc.duration_minutes * 60_000);
    const cust = customerRows[custIdx]!;
    appointments.push({
      demo_session_id: demoSessionId,
      customer_id: cust.id,
      technician_id: techByCode.get(techCode)!,
      service_id: svc.id,
      status: "scheduled",
      scheduled_start: start.toISOString(),
      scheduled_end: end.toISOString(),
      quoted_price_cents: svc.base_price_cents,
      address_json: {
        line1: `${200 + idx} Demo Lane`,
        city: "Dallas",
        state: "TX",
        postalCode: "75201",
      },
      idempotency_key: `seed-appt-${demoSessionId.slice(0, 8)}-${idx}`,
    });
  };

  for (let i = 0; i < 34; i++) {
    const tech = TECHNICIANS[i % TECHNICIANS.length];
    scheduleAppointment(
      tech.code,
      i % customerRows.length,
      SERVICES[i % SERVICES.length].code,
      1 + (i % 14),
      8,
      i,
    );
  }

  for (let j = 0; j < 6; j++) {
    scheduleAppointment("TCH-07", j, j % 2 === 0 ? "AC_DIAG" : "AC_PM", 2 + j, 9, 34 + j);
  }

  const { error: apptErr } = await client.from("appointments").insert(appointments);
  if (apptErr) throw new Error(`seed appointments: ${apptErr.message}`);
}