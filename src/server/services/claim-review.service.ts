import type { ClaimAction } from "@/lib/validation/claims";
import { claimScopeFor, requireRole } from "../domain/access-policy";
import { STAFF_ROLES, type UserActor } from "../domain/actor";
import { assessBenefit, type ApprovalBlocker, type Assessment } from "../domain/assessment";
import { toIsoDate } from "../domain/calendar";
import { ConflictError, InvalidTransitionError, NotFoundError, ValidationError } from "../domain/errors";
import { namesMatch } from "../domain/name-match";
import type { Repositories, UnitOfWork } from "../repositories";
import { STALE_CLAIM, type ClaimSummaryRecord } from "../repositories/claim.repository";
import { transitionClaim } from "./claim-transition";

const BLOCKER_MESSAGES: Record<ApprovalBlocker, string> = {
  AWAITING_CONFIRMATION: "The death has not been reported to us for this policy number.",
  BENEFICIARY_NOT_CONFIRMED: "Confirm which beneficiary the claimant is.",
  SHARES_INCOMPLETE: "The shares on this policy do not add up to 100%.",
  PAYMENTS_IN_FLIGHT: "A payment on this policy has not settled yet, so the amount may still change.",
  NOTHING_PAYABLE: "Nothing is payable on this policy. Reject the claim with the standard reason.",
};

/** What staff need in order to decide a claim. Amounts are kobo, as strings: JSON has no bigint. */
export interface ClaimReviewDto {
  policy: {
    productType: string;
    status: string;
    policyholder: { fullName: string | null; dateOfBirth: string | null };
    coverageStartDate: string | null;
    coverageEndDate: string | null;
    /** The names have not been fetched from the annuity platform yet. */
    awaitingDetails: boolean;
  } | null;
  settlement: {
    phase: "SAVING" | "INCOME";
    dateOfDeath: string;
    /** The claimant gave a different date of death. */
    datesDiffer: boolean;
    contributionsMinor: string;
    fundValueMinor: string | null;
    contributionsAfterDeathMinor: string;
    incomePaidMinor: string;
    incomeOwedMinor: string;
    /** Brought up to date with payments that settled after the death was reported. */
    incomeOverpaidMinor: string;
    paymentsInFlight: number;
  } | null;
  beneficiaries: {
    id: string;
    fullName: string | null;
    relationship: string | null;
    shareBps: number;
    amountMinor: string | null;
    /** The name looks like the claimant's. A hint for the officer, not proof. */
    nameMatches: boolean;
    confirmed: boolean;
  }[];
  totalMinor: string | null;
  payableMinor: string | null;
  /** Fixed at approval. Null before. */
  approvedAmountMinor: string | null;
  blockers: { code: ApprovalBlocker; message: string }[];
  /** Exists once the claim is approved. */
  payout: {
    status: "PENDING" | "ACCEPTED" | "SUCCEEDED" | "FAILED";
    attempts: number;
    lastError: string | null;
    confirmedAt: string | null;
  } | null;
}

type PolicyForAssessment = Awaited<ReturnType<Repositories["policies"]["findForAssessment"]>>;

function assess(claim: ClaimSummaryRecord, policy: PolicyForAssessment | null): Assessment {
  return assessBenefit({
    policy,
    settlement: policy?.settlement ?? null,
    latePayments: policy?.latePayments ?? [],
    beneficiaries: policy?.beneficiaries ?? [],
    confirmedBeneficiaryId: claim.beneficiaryId,
  });
}

async function loadPolicy(repos: Repositories, claim: ClaimSummaryRecord) {
  return claim.policyId ? repos.policies.findForAssessment(claim.policyId) : null;
}

export function createClaimReviewService(deps: { repos: Repositories; uow: UnitOfWork; clock: () => Date }) {
  const { repos, uow, clock } = deps;

  /** Runs `work` on a claim the actor may see, provided it is still as they last saw it. */
  function onClaim(
    actor: UserActor,
    claimId: string,
    version: number,
    work: (tx: Repositories, claim: ClaimSummaryRecord) => Promise<void>,
  ): Promise<void> {
    return uow(async (tx) => {
      const claim = await tx.claims.findByIdInScope(claimScopeFor(actor), claimId);
      if (!claim) throw new NotFoundError("Claim");
      if (claim.version !== version) throw new ConflictError(STALE_CLAIM);
      await work(tx, claim);
    });
  }

  /** Approves this claimant's share, at exactly the amount the officer was shown. */
  async function approve(
    tx: Repositories,
    claim: ClaimSummaryRecord,
    change: { actor: UserActor; reason: string; amountMinor: string; at: Date },
  ) {
    const { actor, reason, at } = change;
    // First, so the state machine's answer comes before anything about the amount.
    await transitionClaim(tx, claim, { to: "APPROVED", actor, reason, at });

    const policy = await loadPolicy(tx, claim);
    const { blockers, payableMinor } = assess(claim, policy);
    if (blockers[0]) throw new ConflictError(BLOCKER_MESSAGES[blockers[0]]);
    if (!policy || payableMinor === null || payableMinor.toString() !== change.amountMinor) {
      throw new ConflictError("The amount payable has changed. Refresh the page and check it again.");
    }
    await tx.claims.update(
      { id: claim.id, version: claim.version + 1 },
      { approvedAmountMinor: payableMinor },
    );
    await tx.audit.append({
      actor,
      action: "claim.amount_approved",
      entityType: "claim",
      entityId: claim.id,
      after: { amountMinor: payableMinor.toString() },
    });
    // Saved with the approval, so an approved claim always has a payout waiting to be sent.
    await tx.payouts.create({
      claimId: claim.id,
      policyId: policy.id,
      amountMinor: payableMinor,
      currency: policy.currency,
    });
    await tx.audit.append({
      actor,
      action: "payout.created",
      entityType: "claim",
      entityId: claim.id,
      after: { amountMinor: payableMinor.toString(), currency: policy.currency },
    });
  }

  return {
    async getReview(actorInput: UserActor | null, claimId: string): Promise<ClaimReviewDto> {
      const actor = requireRole(actorInput, STAFF_ROLES);
      const claim = await repos.claims.findByIdInScope(claimScopeFor(actor), claimId);
      if (!claim) throw new NotFoundError("Claim");
      const policy = await loadPolicy(repos, claim);
      const payout = await repos.payouts.findByClaimId(claimId);
      return toDto(claim, policy, assess(claim, policy), payout);
    },

    /**
     * Records which beneficiary the claimant is, after the officer has checked their ID. The database
     * allows one live claim per beneficiary, so a share cannot be claimed twice.
     */
    async confirmBeneficiary(
      actorInput: UserActor | null,
      claimId: string,
      input: { beneficiaryId: string; version: number },
    ): Promise<void> {
      const actor = requireRole(actorInput, ["CLAIMS_OFFICER"]);
      await onClaim(actor, claimId, input.version, async (tx, claim) => {
        if (claim.status !== "UNDER_REVIEW") {
          throw new InvalidTransitionError(
            "A beneficiary can only be confirmed while the claim is under review.",
          );
        }
        const policy = await loadPolicy(tx, claim);
        const beneficiary = policy?.beneficiaries.find((b) => b.id === input.beneficiaryId);
        const invalid = (message: string) => new ValidationError([{ path: "beneficiaryId", message }]);
        if (!beneficiary) throw invalid("Choose a beneficiary of this policy.");
        if (!beneficiary.fullName) throw invalid("This beneficiary's name is not available yet.");

        await tx.claims.update(claim, { beneficiaryId: beneficiary.id });
        await tx.audit.append({
          actor,
          action: "claim.beneficiary_confirmed",
          entityType: "claim",
          entityId: claimId,
          before: { beneficiaryId: claim.beneficiaryId },
          after: { beneficiaryId: beneficiary.id },
        });
      });
    },

    /** Ask for more, approve, reject or close. The state machine decides who may do which, and when. */
    async act(actorInput: UserActor | null, claimId: string, input: ClaimAction): Promise<void> {
      const actor = requireRole(actorInput, STAFF_ROLES);
      const at = clock();
      await onClaim(actor, claimId, input.version, async (tx, claim) => {
        switch (input.action) {
          case "request-info": {
            const { reason } = input;
            await transitionClaim(tx, claim, { to: "MORE_INFO_NEEDED", actor, reason, at });
            await tx.claims.createInfoRequest({
              claimId,
              requestedById: actor.id,
              message: reason,
              createdAt: at,
            });
            return;
          }
          case "approve":
            return approve(tx, claim, { actor, reason: input.reason, amountMinor: input.amountMinor, at });
          case "reject":
            return transitionClaim(tx, claim, { to: "REJECTED", actor, reason: input.reason, at });
          case "close":
            return transitionClaim(tx, claim, { to: "CLOSED", actor, at });
        }
      });
    },
  };
}

function toDto(
  claim: ClaimSummaryRecord,
  policy: PolicyForAssessment | null,
  assessment: Assessment,
  payout: Awaited<ReturnType<Repositories["payouts"]["findByClaimId"]>>,
): ClaimReviewDto {
  const s = policy?.settlement;
  return {
    policy: policy && {
      productType: policy.productType,
      status: policy.status,
      policyholder: {
        fullName: policy.customer.fullName,
        dateOfBirth: policy.customer.dateOfBirth && toIsoDate(policy.customer.dateOfBirth),
      },
      coverageStartDate: policy.coverageStartDate && toIsoDate(policy.coverageStartDate),
      coverageEndDate: policy.coverageEndDate && toIsoDate(policy.coverageEndDate),
      awaitingDetails: !!s && s.detailsFetchedAt === null,
    },
    settlement: s
      ? {
          phase: s.phase,
          dateOfDeath: s.dateOfDeath,
          datesDiffer: s.dateOfDeath !== toIsoDate(claim.dateOfDeath),
          contributionsMinor: s.contributionsMinor.toString(),
          fundValueMinor: s.fundValueMinor?.toString() ?? null,
          contributionsAfterDeathMinor: s.contributionsAfterDeathMinor.toString(),
          incomePaidMinor: s.incomePaidMinor.toString(),
          incomeOwedMinor: s.incomeOwedMinor.toString(),
          incomeOverpaidMinor: assessment.incomeOverpaidMinor.toString(),
          paymentsInFlight: assessment.paymentsInFlight,
        }
      : null,
    beneficiaries: (policy?.beneficiaries ?? []).map((b) => ({
      id: b.id,
      fullName: b.fullName,
      relationship: b.relationship,
      shareBps: b.shareBps,
      amountMinor: assessment.shares.get(b.id)?.toString() ?? null,
      nameMatches: b.fullName !== null && namesMatch(b.fullName, claim.claimant.fullName),
      confirmed: b.id === claim.beneficiaryId,
    })),
    totalMinor: assessment.totalMinor?.toString() ?? null,
    payableMinor: assessment.payableMinor?.toString() ?? null,
    approvedAmountMinor: claim.approvedAmountMinor?.toString() ?? null,
    blockers: assessment.blockers.map((code) => ({ code, message: BLOCKER_MESSAGES[code] })),
    payout: payout && {
      status: payout.status,
      attempts: payout.attempts,
      lastError: payout.lastError,
      confirmedAt: payout.confirmedAt?.toISOString() ?? null,
    },
  };
}

export type ClaimReviewService = ReturnType<typeof createClaimReviewService>;
