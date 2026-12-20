import { randomUUID } from "node:crypto";
import type { PayoutStatus } from "@/generated/prisma/client";
import type { Db } from "../db";
import type { PaymentEvent } from "../payments/events";

const UNSETTLED: PayoutStatus[] = ["PENDING", "ACCEPTED"];

/**
 * Every update names the statuses it may start from, so steps that overlap (a retry, the provider's
 * answer, the webhook) can never move a payout backwards.
 */
export function createPayoutRepository(db: Db) {
  return {
    /** `claim_id` is unique, so a claim can never have two. */
    async create(input: { claimId: string; policyId: string; amountMinor: bigint; currency: string }) {
      await db.payout.create({ data: { ...input, idempotencyKey: randomUUID() } });
    },

    findByClaimId(claimId: string) {
      return db.payout.findUnique({ where: { claimId } });
    },

    findByKey(idempotencyKey: string) {
      return db.payout.findUnique({ where: { idempotencyKey } });
    },

    async listPendingIds(take: number): Promise<string[]> {
      const where = { status: "PENDING" as const };
      const rows = await db.payout.findMany({
        where,
        select: { id: true },
        orderBy: { createdAt: "asc" },
        take,
      });
      return rows.map((r) => r.id);
    },

    /** Counts an attempt and returns what to send. Null if the payout is already settled. */
    async beginAttempt(id: string) {
      const rows = await db.payout.updateManyAndReturn({
        where: { id, status: { in: UNSETTLED } },
        data: { attempts: { increment: 1 } },
      });
      return rows[0] ?? null;
    },

    async markAccepted(id: string, providerReference: string): Promise<void> {
      await db.payout.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "ACCEPTED", providerReference, lastError: null },
      });
    },

    async recordError(id: string, lastError: string): Promise<void> {
      await db.payout.updateMany({ where: { id, status: "PENDING" }, data: { lastError } });
    },

    /** Returns false if it was already settled. Two at once: the second waits, then gets false. */
    async markSucceeded(id: string, providerReference: string, confirmedAt: Date): Promise<boolean> {
      const { count } = await db.payout.updateMany({
        // FAILED too: if the provider now says it paid, believe it, or we would pay again.
        where: { id, status: { in: [...UNSETTLED, "FAILED"] } },
        data: { status: "SUCCEEDED", providerReference, confirmedAt, lastError: null },
      });
      return count === 1;
    },

    async markFailed(id: string, providerReference: string, lastError: string): Promise<boolean> {
      const { count } = await db.payout.updateMany({
        where: { id, status: { in: UNSETTLED } },
        data: { status: "FAILED", providerReference, lastError },
      });
      return count === 1;
    },

    /**
     * Makes a failed payout sendable again under a new key, because the provider would answer the old
     * one with the same failure. Only if it still has the failed key, so two clicks give one new key.
     */
    async renew(id: string, failedKey: string): Promise<boolean> {
      const { count } = await db.payout.updateMany({
        where: { id, status: "FAILED", idempotencyKey: failedKey },
        data: { status: "PENDING", idempotencyKey: randomUUID(), providerReference: null, lastError: null },
      });
      return count === 1;
    },

    /** Returns false if this event was already saved. A concurrent duplicate waits for the first. */
    async saveEvent(event: PaymentEvent): Promise<boolean> {
      const { count } = await db.paymentWebhookEvent.createMany({
        data: { providerEventId: event.id, eventType: event.type, payload: event.data },
        skipDuplicates: true,
      });
      return count === 1;
    },

    async markEventProcessed(providerEventId: string, processedAt: Date): Promise<void> {
      await db.paymentWebhookEvent.update({ where: { providerEventId }, data: { processedAt } });
    },
  };
}

export type PayoutRepository = ReturnType<typeof createPayoutRepository>;
