const ADDRESS_KEYS = ["line1", "city", "state", "postalCode"] as const;

function isCompleteAddress(addr: Record<string, unknown>): boolean {
  return ADDRESS_KEYS.every(
    (key) => typeof addr[key] === "string" && (addr[key] as string).trim().length > 0,
  );
}

function withoutAddress(record: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...record };
  delete rest.address;
  return rest;
}

/**
 * Live models often emit `address: {}` or partial objects when the customer requests a registered address.
 * Strip incomplete address objects before Zod validation; deterministic grounding fills the registered address later.
 */
export function normalizeIntakeParsedValue(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (!("address" in record)) return value;

  const addr = record.address;
  if (addr == null) {
    return withoutAddress(record);
  }
  if (typeof addr !== "object" || Array.isArray(addr)) {
    return withoutAddress(record);
  }
  if (!isCompleteAddress(addr as Record<string, unknown>)) {
    return withoutAddress(record);
  }
  return value;
}