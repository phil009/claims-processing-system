/** Roles mirror the Prisma enum but are declared here so domain code has no ORM dependency. */
export const ROLES = ["CLAIMANT", "CLAIMS_OFFICER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ["CLAIMS_OFFICER", "ADMIN"] as const satisfies readonly Role[];

/** An authenticated, active application user acting on a request. */
export interface UserActor {
  kind: "user";
  id: string;
  role: Role;
  email: string;
  fullName: string;
}

/** The system itself: auto-rejection, payment webhooks, scheduled jobs. */
export interface SystemActor {
  kind: "system";
  /** What part of the system acted, e.g. "coverage-check" or "payment-webhook". */
  source: string;
}

export type Actor = UserActor | SystemActor;

export const systemActor = (source: string): SystemActor => ({ kind: "system", source });

/** For audit and history rows: null actor id means "system". */
export function actorIdOf(actor: Actor): string | null {
  return actor.kind === "user" ? actor.id : null;
}

export function actorRoleOf(actor: Actor): string {
  return actor.kind === "user" ? actor.role : `SYSTEM:${actor.source}`;
}
