import { describe, expect, it } from "vitest";

import {
  isTerminalWorkflowStatus,
  resolveInitialRunId,
} from "@/lib/mission-control/workflow-selection";

describe("resolveInitialRunId", () => {
  const runs = [
    { runId: "11111111-1111-1111-1111-111111111111", workflowType: "recovery", status: "completed", startedAt: "", executionMode: "mock" },
    { runId: "22222222-2222-2222-2222-222222222222", workflowType: "booking", status: "completed", startedAt: "", executionMode: "mock" },
  ];

  it("prefers explicit query runId", () => {
    expect(resolveInitialRunId("33333333-3333-3333-3333-333333333333", runs)).toBe(
      "33333333-3333-3333-3333-333333333333",
    );
  });

  it("falls back to latest session run", () => {
    expect(resolveInitialRunId("", runs)).toBe(runs[0]!.runId);
  });

  it("returns empty when no runs", () => {
    expect(resolveInitialRunId("", [])).toBe("");
  });
});

describe("isTerminalWorkflowStatus", () => {
  it("detects completed, failed, cancelled", () => {
    expect(isTerminalWorkflowStatus("completed")).toBe(true);
    expect(isTerminalWorkflowStatus("running")).toBe(false);
  });
});