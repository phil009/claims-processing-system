import type { ClaimStatus } from "./claim-state-machine";

/** Reasons written for the claimant. An approval reason is an internal note. */
export const REASON_SHOWN_TO_CLAIMANT: ReadonlySet<ClaimStatus> = new Set(["REJECTED", "MORE_INFO_NEEDED"]);

const TEXT: Record<ClaimStatus, { title: string; body: string }> = {
  SUBMITTED: { title: "We have your claim", body: "We will tell you when an officer starts reviewing it." },
  UNDER_REVIEW: { title: "Your claim is being reviewed", body: "An officer is looking at your documents." },
  MORE_INFO_NEEDED: { title: "We need something from you", body: "Open your claim to send it." },
  APPROVED: { title: "Your claim is approved", body: "We will tell you when the payment is confirmed." },
  REJECTED: { title: "Your claim was not approved", body: "Open your claim to see the details." },
  PAID: { title: "Your claim has been paid", body: "The payment has been confirmed." },
  CLOSED: { title: "Your claim is closed", body: "There is nothing more for you to do." },
};

/** What the claimant is told when their claim reaches a status. */
export function notificationFor(status: ClaimStatus, reason: string | null): { title: string; body: string } {
  const { title, body } = TEXT[status];
  return { title, body: reason && REASON_SHOWN_TO_CLAIMANT.has(status) ? `${reason}\n${body}` : body };
}
