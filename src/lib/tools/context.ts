import type { DatabaseClient } from "@/lib/db/client";
import type { SessionScope } from "@/lib/db/scope";

export type ToolContext = SessionScope & {
  client: DatabaseClient;
};

export type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: { code: string; message: string; field?: string }[] };