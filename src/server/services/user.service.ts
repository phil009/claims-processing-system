import { requireRole } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import type { UserRepository } from "../repositories/user.repository";

export interface OfficerDto {
  id: string;
  fullName: string;
  email: string;
}

export function createUserService(deps: { users: UserRepository }) {
  return {
    /** Admin only: the officers a claim can be assigned to. */
    async listOfficers(actor: UserActor | null): Promise<OfficerDto[]> {
      requireRole(actor, ["ADMIN"]);
      const officers = await deps.users.listActiveByRole("CLAIMS_OFFICER");
      return officers.map(({ id, fullName, email }) => ({ id, fullName, email }));
    },
  };
}

export type UserService = ReturnType<typeof createUserService>;
