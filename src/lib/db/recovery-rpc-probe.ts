import type { DatabaseClient } from "@/lib/db/client";
import { probeApplyRecoveryPlanTransactionalRpc } from "@/lib/db/apply-recovery-rpc-probe";

export type RecoveryRpcCapability = {
  rpcAvailable: boolean;
  hardened: boolean;
  messages: string[];
};

export async function probeRecoveryRpcCapabilities(
  client: DatabaseClient,
): Promise<RecoveryRpcCapability> {
  const messages: string[] = [];
  const rpc = await probeApplyRecoveryPlanTransactionalRpc(client);

  let hardened = false;
  const { error: metaErr } = await client.from("notifications").select("metadata_json").limit(1);
  if (!metaErr) {
    hardened = true;
  } else {
    messages.push("PENDING DB: notifications.metadata_json (apply 20251128100007_phase5_recovery_rpc_hardening.sql)");
  }

  if (!rpc.available) {
    messages.push("PENDING DB: apply_recovery_plan_transactional RPC not reachable");
  }

  return { rpcAvailable: rpc.available, hardened, messages };
}