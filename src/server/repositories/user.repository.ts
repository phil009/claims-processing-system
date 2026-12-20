import type { Role } from "../domain/actor";
import type { Db } from "../db";

export interface UserRecord {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
}

const select = { id: true, email: true, fullName: true, role: true, isActive: true } as const;

export function createUserRepository(db: Db) {
  return {
    findById(id: string): Promise<UserRecord | null> {
      return db.user.findUnique({ where: { id }, select });
    },

    /** Active officers, plus any of `alsoIds` who have been deactivated. */
    listOfficers(alsoIds: string[]): Promise<UserRecord[]> {
      return db.user.findMany({
        where: { role: "CLAIMS_OFFICER", OR: [{ isActive: true }, { id: { in: alsoIds } }] },
        select,
        orderBy: { fullName: "asc" },
      });
    },

    /** Self-registration only ever creates claimants. Staff accounts are provisioned by admins/seed. */
    createClaimant(input: { id: string; email: string; fullName: string }): Promise<UserRecord> {
      return db.user.create({ data: { ...input, role: "CLAIMANT" }, select });
    },
  };
}

export type UserRepository = ReturnType<typeof createUserRepository>;
