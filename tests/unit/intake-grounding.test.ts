import { describe, expect, it, vi, afterEach } from "vitest";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";
import { applyIntakeGrounding } from "@/lib/workflows/intake-grounding";
import type { IntakeOutput } from "@/lib/agents/schemas";
import type { CustomerRow } from "@/types/database";
import * as customers from "@/lib/tools/customers";

const catalog: CompactServiceCatalogEntry[] = [
  {
    code: "AC_DIAG",
    name: "AC diagnostic visit",
    description: "",
    tier: "standard",
    skills: [],
    requiresEstimate: false,
  },
];

const customer1: CustomerRow = {
  id: "11111111-1111-4111-8111-111111111111",
  demo_session_id: "s",
  external_ref: "CUST-001",
  full_name: "Demo Customer 1",
  email: "customer1@demo-texascomfort.example",
  phone: "555-1001",
  address_line1: "101 Main Street",
  address_line2: null,
  city: "Dallas",
  state: "TX",
  postal_code: "75201",
  latitude: null,
  longitude: null,
  created_at: "",
  updated_at: "",
};

const customer2: CustomerRow = {
  ...customer1,
  id: "22222222-2222-4222-8222-222222222222",
  external_ref: "CUST-002",
  full_name: "Demo Customer 2",
  email: "customer2@demo-texascomfort.example",
  address_line1: "102 Main Street",
};

const baseIntake: IntakeOutput = {
  status: "complete",
  customerRef: "unknown",
  problemDescription: "AC issue",
  preferredWindow: { dateIso: "relative:next_week", timePreference: "morning" },
  missingFields: [],
};

describe("applyIntakeGrounding (live-shaped)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects portal identity mismatch when agent names another customer", async () => {
    vi.spyOn(customers, "findCustomer").mockImplementation(async (_ctx, raw) => {
      const query = raw as { customerId?: string; email?: string };
      if (query.customerId === customer1.id) {
        return { ok: true, data: customer1 };
      }
      if (query.email === customer2.email) {
        return { ok: true, data: customer2 };
      }
      return { ok: true, data: null };
    });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: baseIntake,
      customerRequest:
        "Demo account context\nEmail: customer2@demo-texascomfort.example\nCustomer request:\nAC not cooling",
      catalog,
      portalCustomerId: customer1.id,
      bookingChannel: "customer_portal",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.clarificationMessage).toMatch(/selected demo profile/i);
    }
  });

  it("flags conflicting customer number and email in operations channel", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: customer2 });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: baseIntake,
      customerRequest:
        "customer1@demo-texascomfort.example — Demo Customer 2 needs AC diagnostic next week morning.",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.clarificationMessage).toMatch(/conflicting customer identifiers/i);
    }
  });

  it("uses registered address when requested and intake omits address (live-shaped)", async () => {
    const customer5 = { ...customer1, id: "55555555-5555-4555-8555-555555555555", email: "customer5@demo-texascomfort.example", address_line1: "205 Cedar Lane" };
    vi.spyOn(customers, "findCustomer").mockImplementation(async (_ctx, raw) => {
      const query = raw as { email?: string };
      if (query.email === customer5.email) return { ok: true, data: customer5 };
      return { ok: true, data: null };
    });

    const intakeAfterNormalize: IntakeOutput = {
      ...baseIntake,
      status: "complete",
      customerRef: customer5.email,
    };

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: intakeAfterNormalize,
      customerRequest:
        "Hi, I'm Demo Customer 5. I need AC preventive maintenance at my registered service address. Schedule next week morning.",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.intake.address?.line1).toBe(customer5.address_line1);
      expect(result.intake.customerId).toBe(customer5.id);
    }
  });

  it("accepts prose citing the customer's registered street when intake omits address", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: customer1 });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: { ...baseIntake, status: "complete", customerRef: customer1.email },
      customerRequest:
        "customer1@demo-texascomfort.example at 101 Main Street Dallas TX 75201 — AC not cooling upstairs, next week morning.",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.intake.address?.line1).toBe(customer1.address_line1);
    }
  });

  it("requires full address when an alternate street is requested but intake has no complete address", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: customer1 });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: { ...baseIntake, status: "complete", customerRef: customer1.email },
      customerRequest:
        "Demo Customer 1 needs AC diagnostic at 500 Oak Street next week morning (not the registered address).",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.clarificationMessage).toMatch(/full service street address/i);
    }
  });

  it("preserves a complete alternate address from intake", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: customer1 });
    const alternate = { line1: "500 Oak Street", city: "Dallas", state: "TX", postalCode: "75204" };

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: { ...baseIntake, status: "complete", customerRef: customer1.email, address: alternate },
      customerRequest: "Demo Customer 1 needs AC diagnostic at 500 Oak Street next week morning.",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.intake.address?.line1).toBe(alternate.line1);
    }
  });

  it("does not fabricate customer when identity is unknown", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: null });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: baseIntake,
      customerRequest: "AC not cooling next week morning.",
      catalog,
      bookingChannel: "operations",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.customer).toBeNull();
      expect(result.intake.customerId).toBeUndefined();
    }
  });

  it("binds portal channel to registered address even when agent proposes a street", async () => {
    vi.spyOn(customers, "findCustomer").mockResolvedValue({ ok: true, data: customer1 });

    const result = await applyIntakeGrounding({
      ctx: { client: {}, demoSessionId: "s", sessionToken: "t" } as never,
      intake: {
        ...baseIntake,
        address: { line1: "999 Other Ave", city: "Dallas", state: "TX", postalCode: "75202" },
      },
      customerRequest: "Demo account context\nCustomer request:\nVisit 500 Fake Street for AC diagnostic",
      catalog,
      portalCustomerId: customer1.id,
      bookingChannel: "customer_portal",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.intake.address?.line1).toBe(customer1.address_line1);
    }
  });
});