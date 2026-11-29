import { cookies } from "next/headers";
import { z } from "zod";
import type { DatabaseClient } from "@/lib/db/client";
import type { CustomerRow } from "@/types/database";

export const DEMO_CUSTOMER_COOKIE = "serviceops_demo_customer";

const customerIdSchema = z.string().uuid();

export type DemoCustomerProfile = {
  id: string;
  externalRef: string | null;
  fullName: string;
  email: string;
  phone: string;
  address: {
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string;
  };
};

export function toDemoCustomerProfile(row: CustomerRow): DemoCustomerProfile {
  return {
    id: row.id,
    externalRef: row.external_ref,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    address: {
      line1: row.address_line1,
      line2: row.address_line2,
      city: row.city,
      state: row.state,
      postalCode: row.postal_code,
    },
  };
}

export async function listSessionDemoCustomers(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<DemoCustomerProfile[]> {
  const { data, error } = await client
    .from("customers")
    .select(
      "id, external_ref, full_name, email, phone, address_line1, address_line2, city, state, postal_code",
    )
    .eq("demo_session_id", demoSessionId)
    .order("external_ref", { ascending: true });

  if (error) {
    throw new Error(`Failed to load demo customers: ${error.message}`);
  }

  return (data ?? []).map((row) =>
    toDemoCustomerProfile({
      ...row,
      demo_session_id: demoSessionId,
      latitude: null,
      longitude: null,
      created_at: "",
    } as CustomerRow),
  );
}

export async function loadValidatedDemoCustomer(
  client: DatabaseClient,
  demoSessionId: string,
  customerId: string,
): Promise<CustomerRow | null> {
  const parsed = customerIdSchema.safeParse(customerId);
  if (!parsed.success) return null;

  const { data, error } = await client
    .from("customers")
    .select("*")
    .eq("demo_session_id", demoSessionId)
    .eq("id", parsed.data)
    .maybeSingle();

  if (error) return null;
  return (data as CustomerRow | null) ?? null;
}

export async function resolveDemoCustomerFromCookie(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<CustomerRow | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(DEMO_CUSTOMER_COOKIE)?.value;
  if (!raw) return null;
  return loadValidatedDemoCustomer(client, demoSessionId, raw);
}

export async function setDemoCustomerCookie(customerId: string): Promise<void> {
  const parsed = customerIdSchema.safeParse(customerId);
  if (!parsed.success) {
    throw new Error("INVALID_CUSTOMER_ID");
  }
  const cookieStore = await cookies();
  cookieStore.set(DEMO_CUSTOMER_COOKIE, parsed.data, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearDemoCustomerCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(DEMO_CUSTOMER_COOKIE);
}