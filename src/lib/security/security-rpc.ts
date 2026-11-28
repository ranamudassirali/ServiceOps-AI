import { ProviderError } from "@/lib/llm/types";
import { allowsLocalSecurityBypass, requiresDurableSecurityControls } from "@/lib/security/deployment-mode";

export function isSecurityRpcMissing(message: string): boolean {
  return /PGRST202|Could not find the function|schema cache|42883|function .* does not exist/i.test(
    message,
  );
}

export function assertLiveSecurityRpcDeployed(rpcName: string, errorMessage?: string, errorCode?: string): void {
  const blob = `${errorMessage ?? ""} ${errorCode ?? ""}`;
  if (!isSecurityRpcMissing(blob)) {
    return;
  }
  throw new ProviderError(
    "LIVE_DISABLED",
    `Required security RPC "${rpcName}" is not deployed. Apply Phase 7 Supabase migrations before live execution.`,
  );
}

export class SecurityControlError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "SecurityControlError";
  }
}

type AssertOptions = {
  /** Live LLM / budget paths always fail closed when RPCs are missing. */
  liveContext?: boolean;
};

export function assertSecurityControlAvailable(
  rpcName: string,
  error?: { message: string; code?: string },
  options?: AssertOptions,
): void {
  if (!error) {
    return;
  }
  const blob = `${error.message} ${error.code ?? ""}`;
  if (!isSecurityRpcMissing(blob)) {
    throw new SecurityControlError("SECURITY_RPC_FAILED", `Security RPC failed: ${error.message}`);
  }

  if (options?.liveContext || requiresDurableSecurityControls()) {
    throw new SecurityControlError(
      "SECURITY_RPC_UNAVAILABLE",
      `Required security RPC "${rpcName}" is not deployed.`,
    );
  }

  if (allowsLocalSecurityBypass()) {
    return;
  }

  // Local mock default: migrations optional until operator enables SECURITY_STRICT.
}