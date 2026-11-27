export const ToolPermission = {
  READ_CUSTOMERS: "read:customers",
  WRITE_CUSTOMERS: "write:customers",
  READ_POLICIES: "read:policies",
  READ_SERVICES: "read:services",
  READ_SCHEDULING: "read:scheduling",
  WRITE_SCHEDULING: "write:scheduling",
  READ_RECOVERY: "read:recovery",
  WRITE_RECOVERY: "write:recovery",
  WRITE_NOTIFICATIONS: "write:notifications",
  READ_METRICS: "read:metrics",
} as const;

export type ToolPermissionCode = (typeof ToolPermission)[keyof typeof ToolPermission];