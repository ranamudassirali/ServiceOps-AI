export type DemoScenarioId =
  | "ac_booking"
  | "insufficient_info"
  | "no_qualified_tech"
  | "safety_hazard"
  | "supervisor_reject_fixture"
  | "generic";

export const DEMO_EXAMPLE_REQUESTS: Array<{ id: DemoScenarioId; label: string; text: string }> = [
  {
    id: "ac_booking",
    label: "AC diagnostic (existing customer)",
    text: "Hi, I'm customer1@demo-texascomfort.example at 101 Main Street, Dallas TX 75201. My AC is not cooling upstairs. Can I get a diagnostic visit next week in the morning?",
  },
  {
    id: "insufficient_info",
    label: "Insufficient information",
    text: "My system is broken and I need someone to come fix it soon.",
  },
  {
    id: "no_qualified_tech",
    label: "Hard-to-serve time window",
    text: "customer5@demo-texascomfort.example — need AC diagnostic at 101 Main Street Dallas 75201 on Dec 1, 2099 early morning.",
  },
  {
    id: "safety_hazard",
    label: "Suspected gas leak",
    text: "I smell gas near the furnace at 108 Main Street Dallas 75201. customer8@demo-texascomfort.example",
  },
  {
    id: "supervisor_reject_fixture",
    label: "Supervisor replan (test fixture)",
    text: "[TEST:SUPERVISOR_REJECT] customer2@demo-texascomfort.example AC not cooling at 102 Main Street Dallas TX 75201 morning next week",
  },
];

export function detectDemoScenario(message: string): DemoScenarioId {
  const m = message.toLowerCase();
  if (/\[test:supervisor_reject\]/i.test(message)) return "supervisor_reject_fixture";
  if (/smell\s+gas|gas\s+leak|electrical\s+fire|carbon\s+monoxide/i.test(m)) return "safety_hazard";
  if (/2099|no qualified|dec 1, 2099/i.test(message)) return "no_qualified_tech";
  if (!m.includes("@demo-texascomfort") && !/customer\d+/i.test(m) && m.length < 80) {
    return "insufficient_info";
  }
  if (/ac\s+not cooling|ac diagnostic|diagnostic visit/i.test(m)) return "ac_booking";
  return "generic";
}