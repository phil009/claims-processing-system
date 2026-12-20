/** Everything the audit log records. */
export const AUDIT_ACTIONS = [
  "claim.filed",
  "claim.assigned",
  "claim.status_changed",
  "claim.beneficiary_confirmed",
  "claim.amount_approved",
  "claim.documents_added",
  "claim.policy_linked",
  "document.viewed",
  "payout.created",
  "payout.retried",
  "payout.confirmed",
  "payout.failed",
  "policy.death_reported",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
