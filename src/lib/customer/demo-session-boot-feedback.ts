import { getDemoSessionRateLimitCooldownMs } from "@/lib/customer/demo-session-bootstrap";
import type { DemoSessionBootstrapResult } from "@/lib/customer/demo-session-bootstrap";

export function formatDemoRetryCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (minutes <= 0) return `${seconds}s`;
  if (seconds === 0) return `${minutes}m`;
  return `${minutes}m ${seconds}s`;
}

export function demoSessionBootstrapFailureMessage(result: DemoSessionBootstrapResult): string | null {
  if (result.ok) return null;
  return result.message;
}

export function remainingDemoSessionCooldownSeconds(): number {
  return Math.ceil(getDemoSessionRateLimitCooldownMs() / 1000);
}