import { describe, expect, it } from "vitest";
import {
  buildRecoveryImpactHref,
  shouldSkipImpactFetch,
} from "@/features/impact/business-impact-loading";

describe("business impact loading helpers", () => {
  it("builds recovery workflow impact URL with encoded runId", () => {
    const id = "cb243bf7-12b5-4a0c-9c34-dc0dd98951dc";
    expect(buildRecoveryImpactHref(id)).toBe(`/impact?runId=${encodeURIComponent(id)}`);
  });

  it("deduplicates in-flight fetch for same runId", () => {
    expect(
      shouldSkipImpactFetch({
        runId: "abc",
        inflightId: "abc",
        loadedId: null,
        force: false,
      }),
    ).toBe(true);
  });

  it("skips repeat fetch when already loaded unless forced", () => {
    expect(
      shouldSkipImpactFetch({
        runId: "abc",
        inflightId: null,
        loadedId: "abc",
        force: false,
      }),
    ).toBe(true);
    expect(
      shouldSkipImpactFetch({
        runId: "abc",
        inflightId: null,
        loadedId: "abc",
        force: true,
      }),
    ).toBe(false);
  });

  it("allows fetch for new runId", () => {
    expect(
      shouldSkipImpactFetch({
        runId: "def",
        inflightId: null,
        loadedId: "abc",
        force: false,
      }),
    ).toBe(false);
  });
});