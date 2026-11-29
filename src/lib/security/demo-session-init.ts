import type { SessionScope } from "@/lib/db/scope";

/** Whether POST /api/demo/session should consume new-session creation quota. */
export function demoSessionInitRequiresCreationQuota(existing: SessionScope | null): boolean {
  return existing == null;
}