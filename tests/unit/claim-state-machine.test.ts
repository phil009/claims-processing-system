import { describe, expect, it } from "vitest";
import { systemActor, type Actor, type Role } from "@/server/domain/actor";
import { assertTransition, CLAIM_STATUSES, type ClaimStatus } from "@/server/domain/claim-state-machine";
import { ForbiddenError, InvalidTransitionError, ValidationError } from "@/server/domain/errors";

const user = (role: Role): Actor => ({ kind: "user", id: "u", role, email: "u@example.test", fullName: "U" });

const ACTORS = {
  claimant: user("CLAIMANT"),
  officer: user("CLAIMS_OFFICER"),
  admin: user("ADMIN"),
  coverage: systemActor("coverage-check"),
  payment: systemActor("payment-webhook"),
  stranger: systemActor("something-else"),
} satisfies Record<string, Actor>;
type ActorName = keyof typeof ACTORS;

/** The whole lifecycle, written out independently of the implementation. Anything absent is forbidden. */
const ALLOWED: Record<string, ActorName[]> = {
  "SUBMITTED>UNDER_REVIEW": ["admin"],
  "SUBMITTED>REJECTED": ["coverage"],
  "UNDER_REVIEW>MORE_INFO_NEEDED": ["officer"],
  "UNDER_REVIEW>APPROVED": ["officer"],
  "UNDER_REVIEW>REJECTED": ["officer"],
  "MORE_INFO_NEEDED>UNDER_REVIEW": ["claimant"],
  "APPROVED>PAID": ["payment"],
  "PAID>CLOSED": ["officer", "admin"],
  "REJECTED>CLOSED": ["officer", "admin"],
};

const attempt = (from: ClaimStatus, to: ClaimStatus, actor: Actor, reason: string | null = "Because.") =>
  assertTransition({ from, to, actor, reason });

const pairs = CLAIM_STATUSES.flatMap((from) => CLAIM_STATUSES.map((to) => [from, to] as const));

describe("claim state machine", () => {
  // 7 × 7 status pairs, each tried by every kind of actor.
  it.each(pairs)("%s → %s", (from, to) => {
    const allowed = ALLOWED[`${from}>${to}`];
    for (const [name, actor] of Object.entries(ACTORS)) {
      const run = () => attempt(from, to, actor);
      if (!allowed) expect(run, name).toThrow(InvalidTransitionError);
      else if (allowed.includes(name as ActorName)) expect(run, name).not.toThrow();
      else expect(run, name).toThrow(ForbiddenError);
    }
  });

  it.each([
    ["UNDER_REVIEW", "REJECTED", ACTORS.officer],
    ["UNDER_REVIEW", "APPROVED", ACTORS.officer],
    ["UNDER_REVIEW", "MORE_INFO_NEEDED", ACTORS.officer],
    ["SUBMITTED", "REJECTED", ACTORS.coverage],
  ] as const)("%s → %s needs a reason", (from, to, actor) => {
    expect(() => attempt(from, to, actor, null)).toThrow(ValidationError);
    expect(() => attempt(from, to, actor, "   ")).toThrow(ValidationError);
  });

  it("does not need a reason to start a review", () => {
    expect(() => attempt("SUBMITTED", "UNDER_REVIEW", ACTORS.admin, null)).not.toThrow();
  });
});
