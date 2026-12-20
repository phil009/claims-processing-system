import "server-only";
import { redirect } from "next/navigation";
import type { Role, UserActor } from "../domain/actor";
import { getCurrentActor } from "./session";

export function homePathFor(role: Role): string {
  switch (role) {
    case "CLAIMANT":
      return "/claims";
    case "CLAIMS_OFFICER":
      return "/officer";
    case "ADMIN":
      return "/admin";
  }
}

/**
 * For Server Component pages and layouts: redirect rather than throw. This is a UX guard; the data
 * these pages load comes from services that enforce the same rules independently.
 */
export async function requirePageRole(roles: readonly Role[]): Promise<UserActor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  if (!roles.includes(actor.role)) redirect(homePathFor(actor.role));
  return actor;
}
