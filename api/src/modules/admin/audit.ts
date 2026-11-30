import type { Prisma } from "@prisma/client";

/**
 * Every admin action that changes something goes through here, inside the same transaction as the
 * change, so there is never a change without its record (or a record without its change).
 * New actions (suspend a user, cancel a room...) add a value to AdminAction and call this.
 */
export type AdminAction = "VERIFY_COMMUNITY" | "UNVERIFY_COMMUNITY";
export type AdminTargetType = "COMMUNITY" | "USER" | "ROOM";

export async function recordAudit(
  tx: Prisma.TransactionClient,
  entry: {
    adminId: string;
    action: AdminAction;
    targetType: AdminTargetType;
    targetId: string;
    targetLabel: string;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await tx.adminAuditLog.create({
    data: {
      adminId: entry.adminId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      targetLabel: entry.targetLabel,
      ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
    },
  });
}
