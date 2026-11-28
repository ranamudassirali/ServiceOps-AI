import { describe, expect, it } from "vitest";
import { pickActiveDisruptionId } from "@/features/recovery/recovery-center-storage";

describe("pickActiveDisruptionId", () => {
  const active = [
    { id: "aaaa", technicianId: "t1", reason: "a", status: "active", unavailableFrom: "", unavailableUntil: null, createdAt: "" },
    { id: "bbbb", technicianId: "t2", reason: "b", status: "active", unavailableFrom: "", unavailableUntil: null, createdAt: "" },
  ];

  it("restores stored id when still active", () => {
    expect(pickActiveDisruptionId("bbbb", active)).toBe("bbbb");
  });

  it("falls back to first active when stored id is missing", () => {
    expect(pickActiveDisruptionId("gone-id", active)).toBe("aaaa");
  });

  it("returns null when no active disruptions", () => {
    expect(pickActiveDisruptionId("aaaa", [])).toBeNull();
  });
});