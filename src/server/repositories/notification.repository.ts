import type { Db } from "../db";
import type { ClaimStatus } from "../domain/claim-state-machine";

export function createNotificationRepository(db: Db) {
  return {
    /** Tells whoever filed the claim. */
    async createForClaimant(
      claimId: string,
      message: { status: ClaimStatus; title: string; body: string; at: Date },
    ): Promise<void> {
      const { claimantId } = await db.claim.findUniqueOrThrow({
        where: { id: claimId },
        select: { claimantId: true },
      });
      const { status, title, body, at } = message;
      await db.notification.create({
        data: { userId: claimantId, claimId, type: status, title, body, createdAt: at },
      });
    },

    listForUser(userId: string, take: number) {
      return db.notification.findMany({
        where: { userId, claimId: { not: null } },
        include: { claim: { select: { id: true, reference: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
      });
    },

    countUnread(userId: string): Promise<number> {
      return db.notification.count({ where: { userId, readAt: null } });
    },

    async markRead(userId: string, upTo: Date, readAt: Date): Promise<void> {
      await db.notification.updateMany({
        where: { userId, readAt: null, createdAt: { lte: upTo } },
        data: { readAt },
      });
    },

    listUnsent(since: Date, take: number) {
      return db.notification.findMany({
        where: { emailStatus: null, createdAt: { gte: since } },
        select: {
          id: true,
          title: true,
          user: { select: { email: true } },
          claim: { select: { reference: true } },
        },
        orderBy: { createdAt: "asc" },
        take,
      });
    },

    async setEmailStatus(id: string, emailStatus: "SENT" | "FAILED"): Promise<void> {
      await db.notification.update({ where: { id }, data: { emailStatus } });
    },
  };
}

export type NotificationRepository = ReturnType<typeof createNotificationRepository>;
