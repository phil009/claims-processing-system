import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "../db";
import { actorIdOf, actorRoleOf, type Actor } from "../domain/actor";

export interface AuditEntry {
  actor: Actor;
  action: string;
  entityType: "claim" | "policy";
  entityId: string;
  /** Entries can never be corrected or erased, so never put personal data or free text in these. */
  before?: Prisma.InputJsonObject;
  after?: Prisma.InputJsonObject;
}

export function createAuditRepository(db: Db) {
  return {
    async append({ actor, ...entry }: AuditEntry): Promise<void> {
      await db.auditLog.create({
        data: { ...entry, actorId: actorIdOf(actor), actorRole: actorRoleOf(actor) },
      });
    },
  };
}

export type AuditRepository = ReturnType<typeof createAuditRepository>;
