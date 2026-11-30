export type RecoveryImpactPayload = {
  mode?: string;
  workflowStatus?: string;
  proposedMetrics?: Record<string, number>;
  appliedMetrics?: Record<string, number>;
};

export function buildRecoveryImpactHref(workflowRunId: string): string {
  return `/impact?runId=${encodeURIComponent(workflowRunId)}`;
}

export function shouldSkipImpactFetch(params: {
  runId: string;
  inflightId: string | null;
  loadedId: string | null;
  force: boolean;
}): boolean {
  if (!params.runId.trim()) return true;
  if (params.inflightId === params.runId) return true;
  if (!params.force && params.loadedId === params.runId) return true;
  return false;
}

export async function fetchRecoveryImpactMetrics(
  workflowRunId: string,
  signal?: AbortSignal,
): Promise<RecoveryImpactPayload> {
  const trimmed = workflowRunId.trim();
  const res = await fetch(`/api/recovery/impact?workflowRunId=${encodeURIComponent(trimmed)}`, { signal });
  const json = (await res.json()) as RecoveryImpactPayload & { message?: string };
  if (!res.ok) {
    const msg =
      res.status === 404
        ? "Recovery workflow not found in this demo session."
        : (json.message ?? "Could not load impact metrics for this workflow.");
    throw new Error(msg);
  }
  return json;
}