import { describe, expect, it } from "vitest";

import { formatToolDuration } from "@/components/design-system/tool-execution-row";

describe("formatToolDuration", () => {
  it("marks zero and missing durations as not measured", () => {
    expect(formatToolDuration(undefined)).toBe("Duration not measured");
    expect(formatToolDuration(0)).toBe("Duration not measured");
  });

  it("formats positive millisecond durations", () => {
    expect(formatToolDuration(42)).toBe("42 ms");
    expect(formatToolDuration(1500)).toBe("1.50 s");
  });
});