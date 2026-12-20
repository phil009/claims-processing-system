import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "../db";
import { actorIdOf, actorRoleOf, type Actor } from "../domain/actor";
import type { AuditAction } from "../domain/audit-actions";

export interface AuditEntry {
  actor: Actor;
  action: AuditAction;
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

    /** Newest first. */
    async list(filter: { action?: AuditAction; claimReference?: string; skip: number; take: number }) {
      const { action, claimReference, skip, take } = filter;
      const where: Prisma.AuditLogWhereInput = { action };
      if (claimReference) {
        const claim = await db.claim.findUnique({
          where: { reference: claimReference },
          select: { id: true },
        });
        if (!claim) return { rows: [], total: 0 };
        where.entityType = "claim";
        where.entityId = claim.id;
      }
      const [rows, total] = await Promise.all([
        db.auditLog.findMany({
          where,
          include: { actor: { select: { fullName: true } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
        }),
        db.auditLog.count({ where }),
      ]);
      return { rows, total };
    },

    /** What to call the things that entries refer to by id. */
    async findNames(ids: {
      claimIds: string[];
      policyIds: string[];
      userIds: string[];
      beneficiaryIds: string[];
    }): Promise<Map<string, string>> {
      const [claims, policies, users, beneficiaries] = await Promise.all([
        db.claim.findMany({ where: { id: { in: ids.claimIds } }, select: { id: true, reference: true } }),
        db.policy.findMany({
          where: { id: { in: ids.policyIds } },
          select: { id: true, policyNumber: true },
        }),
        db.user.findMany({ where: { id: { in: ids.userIds } }, select: { id: true, fullName: true } }),
        db.beneficiary.findMany({
          where: { id: { in: ids.beneficiaryIds }, fullName: { not: null } },
          select: { id: true, fullName: true },
        }),
      ]);
      return new Map([
        ...claims.map((c) => [c.id, c.reference] as const),
        ...policies.map((p) => [p.id, p.policyNumber] as const),
        ...users.map((u) => [u.id, u.fullName] as const),
        ...beneficiaries.map((b) => [b.id, b.fullName!] as const),
      ]);
    },
  };
}

export type AuditRepository = ReturnType<typeof createAuditRepository>;
