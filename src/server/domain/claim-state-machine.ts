import type { Actor, Role } from "./actor";
import { ForbiddenError, InvalidTransitionError, ValidationError } from "./errors";

/**
 * The only place that decides how a claim may move, and who may move it.
 *
 *   SUBMITTED ─ assign ─► UNDER_REVIEW ─► APPROVED ─ webhook ─► PAID ─► CLOSED
 *       │                  │  ▲    │                                      ▲
 *       │   request info   ▼  │    └────────► REJECTED ───────────────────┘
 *       │            MORE_INFO_NEEDED            ▲
 *       └────────── failed coverage check ───────┘
 */
export const CLAIM_STATUSES = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "MORE_INFO_NEEDED",
  "APPROVED",
  "REJECTED",
  "PAID",
  "CLOSED",
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

type SystemSource = "coverage-check" | "payment-webhook";

interface Rule {
  roles?: readonly Role[];
  system?: SystemSource;
  reasonRequired?: boolean;
}

const TRANSITIONS: Record<ClaimStatus, Partial<Record<ClaimStatus, Rule>>> = {
  SUBMITTED: {
    UNDER_REVIEW: { roles: ["ADMIN"] }, // by assigning an officer
    REJECTED: { system: "coverage-check", reasonRequired: true },
  },
  UNDER_REVIEW: {
    MORE_INFO_NEEDED: { roles: ["CLAIMS_OFFICER"], reasonRequired: true },
    // Admins assign but do not decide: no one person can both route a claim and approve it.
    APPROVED: { roles: ["CLAIMS_OFFICER"], reasonRequired: true },
    REJECTED: { roles: ["CLAIMS_OFFICER"], reasonRequired: true },
  },
  MORE_INFO_NEEDED: { UNDER_REVIEW: { roles: ["CLAIMANT"] } },
  APPROVED: { PAID: { system: "payment-webhook" } }, // never by a person
  REJECTED: { CLOSED: { roles: ["CLAIMS_OFFICER", "ADMIN"] } },
  PAID: { CLOSED: { roles: ["CLAIMS_OFFICER", "ADMIN"] } },
  CLOSED: {},
};

export interface TransitionRequest {
  from: ClaimStatus;
  to: ClaimStatus;
  actor: Actor;
  reason?: string | null;
}

/** Throws unless this actor may make this move. Whether the claim is *theirs* is the access policy's job. */
export function assertTransition({ from, to, actor, reason }: TransitionRequest): void {
  const rule = TRANSITIONS[from][to];
  if (!rule) throw new InvalidTransitionError(`A claim cannot move from ${from} to ${to}.`);

  const permitted =
    actor.kind === "user" ? (rule.roles?.includes(actor.role) ?? false) : rule.system === actor.source;
  if (!permitted) throw new ForbiddenError();

  if (rule.reasonRequired && !reason?.trim()) {
    throw new ValidationError([{ path: "reason", message: "Give a reason." }]);
  }
}
