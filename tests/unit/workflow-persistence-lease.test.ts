import { describe, expect, it, vi } from "vitest";
import { updateWorkflowRun } from "@/lib/workflows/persistence";
import type { DatabaseClient } from "@/lib/db/client";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";

const baseState = {
  status: "running",
  stage: "planning",
  executionMode: "mock",
} as BookingWorkflowState;

describe("leased workflow persistence", () => {
  it("defaults to unleased persistence when mode is omitted", async () => {
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: { ok: true, code: "PERSISTED" }, error: null }),
    } as unknown as DatabaseClient;
    const state: BookingWorkflowState = {
      ...baseState,
      executionLease: { ownerToken: "a".repeat(32), fencingGeneration: 2 },
    };
    await updateWorkflowRun(
      client,
      "11111111-1111-1111-1111-111111111111",
      "22222222-2222-2222-2222-222222222222",
      state,
      "completed",
    );
    expect(client.rpc).toHaveBeenCalledWith(
      "persist_workflow_run_state",
      expect.objectContaining({ p_persistence_mode: "unleased" }),
    );
  });
  it("rejects leased mode when executionLease is missing", async () => {
    const client = { rpc: vi.fn() } as unknown as DatabaseClient;
    await expect(
      updateWorkflowRun(
        client,
        "11111111-1111-1111-1111-111111111111",
        "22222222-2222-2222-2222-222222222222",
        baseState,
        "running",
        "leased",
      ),
    ).rejects.toThrow(/LEASE_REQUIRED/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("calls persist_workflow_run_state atomically when leased", async () => {
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: { ok: true, code: "PERSISTED" }, error: null }),
    } as unknown as DatabaseClient;
    const state: BookingWorkflowState = {
      ...baseState,
      executionLease: { ownerToken: "a".repeat(32), fencingGeneration: 2 },
    };
    await updateWorkflowRun(
      client,
      "11111111-1111-1111-1111-111111111111",
      "22222222-2222-2222-2222-222222222222",
      state,
      "running",
      "leased",
    );
    expect(client.rpc).toHaveBeenCalledWith(
      "persist_workflow_run_state",
      expect.objectContaining({
        p_persistence_mode: "leased",
        p_fencing_generation: 2,
      }),
    );
  });
});