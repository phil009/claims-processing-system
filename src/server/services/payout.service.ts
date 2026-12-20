import { claimScopeFor, requireRole } from "../domain/access-policy";
import { STAFF_ROLES, systemActor, type UserActor } from "../domain/actor";
import type { AuditAction } from "../domain/audit-actions";
import { ConflictError, NotFoundError, UnavailableError } from "../domain/errors";
import type { Logger } from "../logger";
import type { PaymentEvent } from "../payments/events";
import type { PaymentGateway } from "../payments/gateway";
import type { Repositories, UnitOfWork } from "../repositories";
import { transitionClaim } from "./claim-transition";

const paymentProvider = systemActor("payment-webhook");
const ATTEMPTS = 3;
const FIRST_WAIT_MS = 500;
const PAYOUTS_PER_RUN = 20;

/**
 * Pays approved claims. Three things together make sure each is paid exactly once:
 *   1. The payout and its idempotency key are saved with the approval, before the provider is called.
 *   2. No answer means "unknown", so every retry sends the same key and the provider pays once.
 *   3. Only the provider's webhook settles a payout. A new key is made only after it reports a failure.
 */
export function createPayoutService(deps: {
  repos: Repositories;
  uow: UnitOfWork;
  payments: PaymentGateway;
  logger: Logger;
  clock: () => Date;
  sleep: (ms: number) => Promise<void>;
}) {
  const { repos, uow, payments, logger, clock, sleep } = deps;

  /** Returns whether the provider answered, or the payout turned out to be settled already. */
  async function send(payoutId: string): Promise<boolean> {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const payout = await repos.payouts.beginAttempt(payoutId);
      if (!payout) return true;
      const { idempotencyKey, amountMinor, currency } = payout;
      try {
        const { reference } = await payments.createPayment({ idempotencyKey, amountMinor, currency });
        await repos.payouts.markAccepted(payoutId, reference);
        return true;
      } catch (err) {
        logger.warn({ err, payoutId, attempt }, "payment attempt got no answer");
        await repos.payouts.recordError(payoutId, "The payment provider did not answer.");
        if (attempt < ATTEMPTS) await sleep(FIRST_WAIT_MS * 2 ** (attempt - 1));
      }
    }
    return false;
  }

  return {
    /** Sends every payout the provider has not accepted yet, including any a crash left behind. */
    async sendPending(): Promise<void> {
      for (const id of await repos.payouts.listPendingIds(PAYOUTS_PER_RUN)) {
        try {
          await send(id);
        } catch (err) {
          logger.error({ err, payoutId: id }, "payout not sent; will retry");
        }
      }
    },

    /** Lets staff try again. If the provider already has the payment, it only repeats its webhook. */
    async retry(actorInput: UserActor | null, claimId: string): Promise<void> {
      const actor = requireRole(actorInput, STAFF_ROLES);
      const claim = await repos.claims.findByIdInScope(claimScopeFor(actor), claimId);
      if (!claim) throw new NotFoundError("Claim");
      const payout = await repos.payouts.findByClaimId(claimId);
      if (!payout || payout.status === "SUCCEEDED") {
        throw new ConflictError("This claim has no payment to retry.");
      }
      await uow(async (tx) => {
        if (payout.status === "FAILED") await tx.payouts.renew(payout.id, payout.idempotencyKey);
        await tx.audit.append({
          actor,
          action: "payout.retried",
          entityType: "claim",
          entityId: claimId,
          before: { payoutStatus: payout.status },
        });
      });
      if (!(await send(payout.id))) {
        throw new UnavailableError("The payment provider is not answering. Try again in a few minutes.");
      }
    },

    /** Saves a webhook event, once, and settles the payout it is about. */
    async receive(event: PaymentEvent): Promise<{ duplicate: boolean }> {
      const { reference, idempotencyKey, amountMinor, currency } = event.data;
      return uow(async (tx) => {
        if (!(await tx.payouts.saveEvent(event))) return { duplicate: true };

        const payout = await tx.payouts.findByKey(idempotencyKey);
        if (!payout || payout.amountMinor.toString() !== amountMinor || payout.currency !== currency) {
          // Asking the provider to resend would not help. The event stays unprocessed for a person.
          logger.error({ eventId: event.id, payoutId: payout?.id }, "payment event does not match a payout");
          return { duplicate: false };
        }

        const at = clock();
        const { id: payoutId, claimId } = payout;
        const record = (action: AuditAction, after: { reference: string; failureCode?: string }) =>
          tx.audit.append({ actor: paymentProvider, action, entityType: "claim", entityId: claimId, after });

        if (event.type === "payment.succeeded") {
          if (await tx.payouts.markSucceeded(payoutId, reference, at)) {
            const claim = await tx.claims.findByIdInScope({ kind: "all" }, claimId);
            if (!claim) throw new NotFoundError("Claim");
            await transitionClaim(tx, claim, { to: "PAID", actor: paymentProvider, at });
            await record("payout.confirmed", { reference });
          }
        } else {
          const { failureCode } = event.data;
          const lastError = `The payment provider refused the payment (${failureCode}).`;
          if (await tx.payouts.markFailed(payoutId, reference, lastError)) {
            await record("payout.failed", { reference, failureCode });
          } else {
            logger.error({ eventId: event.id, payoutId }, "failure reported for a settled payout ignored");
          }
        }
        await tx.payouts.markEventProcessed(event.id, at);
        return { duplicate: false };
      });
    },
  };
}

export type PayoutService = ReturnType<typeof createPayoutService>;
