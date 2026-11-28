import { randomBytes } from "node:crypto";
import type { DatabaseClient } from "@/lib/db/client";
import {
  SecurityControlError,
  assertSecurityControlAvailable,
  isSecurityRpcMissing,
} from "@/lib/security/security-rpc";
import { requiresDurableSecurityControls } from "@/lib/security/deployment-mode";

const DEFAULT_LEASE_SECONDS = 300;
const GLOBAL_MAX_ACTIVE = 8;

export type WorkflowLeaseHandle = {
  ownerToken: string;
  fencingGeneration: number;
};

export function createWorkflowOwnerToken(): string {
  return randomBytes(24).toString("hex");
}

export async function acquireWorkflowExecutionLease(
  client: DatabaseClient,
  params: {
    demoSessionId: string;
    workflowRunId: string;
    workflowType: "booking" | "recovery";
    disruptionId?: string | null;
    ownerToken: string;
    leaseSeconds?: number;
  },
): Promise<WorkflowLeaseHandle> {
  const { data, error } = await client.rpc("acquire_workflow_execution_lease", {
    p_demo_session_id: params.demoSessionId,
    p_workflow_run_id: params.workflowRunId,
    p_workflow_type: params.workflowType,
    p_disruption_id: params.disruptionId ?? null,
    p_owner_token: params.ownerToken,
    p_lease_seconds: params.leaseSeconds ?? DEFAULT_LEASE_SECONDS,
    p_global_max_active: GLOBAL_MAX_ACTIVE,
  });

  if (error) {
    assertSecurityControlAvailable("acquire_workflow_execution_lease", error);
    if (isSecurityRpcMissing(`${error.message} ${error.code ?? ""}`) && !requiresDurableSecurityControls()) {
      return { ownerToken: params.ownerToken, fencingGeneration: 0 };
    }
    throw new Error(`WORKFLOW_LEASE_UNAVAILABLE: ${error.message}`);
  }

  const payload = (typeof data === "string" ? JSON.parse(data) : data) as {
    ok: boolean;
    code?: string;
    message?: string;
    fencingGeneration?: number;
    retryAfterSeconds?: number;
  };

  if (!payload.ok) {
    if (payload.code === "WORKFLOW_BUSY" || payload.code === "DISRUPTION_BUSY") {
      const err = new SecurityControlError(
        "WORKFLOW_LEASE_BUSY",
        payload.message ?? "Workflow execution capacity reached.",
        payload.retryAfterSeconds,
      );
      throw err;
    }
    throw new Error(payload.message ?? "WORKFLOW_LEASE_DENIED");
  }

  return {
    ownerToken: params.ownerToken,
    fencingGeneration: Number(payload.fencingGeneration ?? 1),
  };
}

export async function releaseWorkflowExecutionLease(
  client: DatabaseClient,
  params: {
    demoSessionId: string;
    workflowRunId: string;
    ownerToken: string;
    fencingGeneration: number;
  },
): Promise<void> {
  const { error } = await client.rpc("release_workflow_execution_lease", {
    p_demo_session_id: params.demoSessionId,
    p_workflow_run_id: params.workflowRunId,
    p_owner_token: params.ownerToken,
    p_fencing_generation: params.fencingGeneration,
  });

  if (error) {
    assertSecurityControlAvailable("release_workflow_execution_lease", error);
  }
}
