import { Prisma, type ClaimStatus, type DocumentType } from "@/generated/prisma/client";
import type { Db } from "../db";
import type { ClaimScope } from "../domain/access-policy";
import { fromIsoDate, type IsoDate } from "../domain/calendar";
import { ConflictError } from "../domain/errors";

export const STALE_CLAIM = "This claim has just changed. Refresh the page and try again.";

/** Translate the domain scope into a Prisma filter. Every claim read goes through this. */
export function scopeToWhere(scope: ClaimScope): Prisma.ClaimWhereInput {
  switch (scope.kind) {
    case "all":
      return {};
    case "claimant":
      return { claimantId: scope.claimantId };
    case "assignedOfficer":
      return { assignedOfficerId: scope.officerId };
  }
}

const summarySelect = {
  id: true,
  reference: true,
  status: true,
  version: true,
  policyId: true,
  policyNumberSubmitted: true,
  dateOfDeath: true,
  submittedAt: true,
  decidedAt: true,
  claimantId: true,
  assignedOfficerId: true,
  beneficiaryId: true,
  approvedAmountMinor: true,
  claimant: { select: { id: true, fullName: true } },
  assignedOfficer: { select: { id: true, fullName: true } },
} satisfies Prisma.ClaimSelect;

const detailSelect = {
  ...summarySelect,
  statusHistory: {
    select: { toStatus: true, reason: true, changedAt: true, changedBy: { select: { fullName: true } } },
    orderBy: { changedAt: "asc" },
  },
  documents: {
    select: {
      id: true,
      docType: true,
      originalFilename: true,
      mimeType: true,
      sizeBytes: true,
      uploadedAt: true,
      supersededAt: true,
    },
    orderBy: { uploadedAt: "asc" },
  },
  infoRequests: {
    where: { resolvedAt: null },
    select: { message: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 1,
  },
} satisfies Prisma.ClaimSelect;

export type ClaimDetailRecord = Prisma.ClaimGetPayload<{ select: typeof detailSelect }>;

export interface NewDocument {
  docType: DocumentType;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export type ClaimSummaryRecord = Prisma.ClaimGetPayload<{ select: typeof summarySelect }>;

export function createClaimRepository(db: Db) {
  return {
    async listInScope(
      scope: ClaimScope,
      filter: { status?: ClaimStatus; unassignedQueue?: boolean; skip: number; take: number },
    ): Promise<{ items: ClaimSummaryRecord[]; total: number }> {
      // ANDed, never merged: a filter on the same column must not be able to replace the scope.
      const where: Prisma.ClaimWhereInput = {
        AND: [
          scopeToWhere(scope),
          filter.status ? { status: filter.status } : {},
          filter.unassignedQueue ? { status: "SUBMITTED", assignedOfficerId: null } : {},
        ],
      };
      const [items, total] = await Promise.all([
        db.claim.findMany({
          where,
          select: summarySelect,
          orderBy: { submittedAt: filter.unassignedQueue ? "asc" : "desc" },
          skip: filter.skip,
          take: filter.take,
        }),
        db.claim.count({ where }),
      ]);
      return { items, total };
    },

    /** Returns null both when the claim does not exist and when it is outside the scope. */
    findByIdInScope(scope: ClaimScope, id: string): Promise<ClaimSummaryRecord | null> {
      return db.claim.findFirst({ where: { id, ...scopeToWhere(scope) }, select: summarySelect });
    },

    findDetailInScope(scope: ClaimScope, id: string): Promise<ClaimDetailRecord | null> {
      return db.claim.findFirst({ where: { id, ...scopeToWhere(scope) }, select: detailSelect });
    },

    countFiledSince(claimantId: string, since: Date): Promise<number> {
      return db.claim.count({ where: { claimantId, submittedAt: { gte: since } } });
    },

    /** Creates a SUBMITTED claim with its first history row. */
    async create(input: {
      claimantId: string;
      policyNumber: string;
      policyId: string | null;
      dateOfDeath: IsoDate;
      submittedAt: Date;
    }): Promise<{ id: string; reference: string; status: "SUBMITTED"; version: number }> {
      const { claimantId, submittedAt } = input;
      const [row] = await db.$queryRaw<{ n: bigint }[]>`SELECT nextval('claim_reference_seq') AS n`;
      const reference = `LC-${submittedAt.getUTCFullYear()}-${String(row!.n).padStart(6, "0")}`;
      try {
        const claim = await db.claim.create({
          data: {
            reference,
            claimantId,
            policyId: input.policyId,
            policyNumberSubmitted: input.policyNumber,
            dateOfDeath: fromIsoDate(input.dateOfDeath),
            submittedAt,
            statusHistory: {
              create: { toStatus: "SUBMITTED", changedById: claimantId, changedAt: submittedAt },
            },
          },
          select: { id: true, version: true },
        });
        return { ...claim, reference, status: "SUBMITTED" };
      } catch (err) {
        // The unique index "claims_one_live_per_claimant_policy" also catches two requests at once.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new ConflictError("You already have a claim open on this policy.");
        }
        throw err;
      }
    },

    /**
     * Writes a status change and its history row. Use `transitionClaim`, which checks the rules first.
     * Fails if the claim has changed since it was read, so two people cannot act on it at once.
     */
    async changeStatus(input: {
      id: string;
      expectedVersion: number;
      from: ClaimStatus;
      to: ClaimStatus;
      changedById: string | null;
      reason: string | null;
      at: Date;
    }): Promise<void> {
      const { id, from, to, reason, at } = input;
      const { count } = await db.claim.updateMany({
        where: { id, status: from, version: input.expectedVersion },
        data: {
          status: to,
          version: { increment: 1 },
          ...(to === "APPROVED" || to === "REJECTED" ? { decidedAt: at } : {}),
          ...(to === "REJECTED" ? { rejectionReason: reason } : {}),
        },
      });
      if (count === 0) throw new ConflictError(STALE_CLAIM);
      await db.claimStatusHistory.create({
        data: {
          claimId: id,
          fromStatus: from,
          toStatus: to,
          changedById: input.changedById,
          reason,
          changedAt: at,
        },
      });
    },

    /** Updates a claim only if nobody has changed it since it was read. Every edit bumps the version. */
    async update(
      claim: { id: string; version: number },
      data: {
        assignedOfficerId?: string;
        assignedAt?: Date;
        beneficiaryId?: string;
        approvedAmountMinor?: bigint;
      },
    ): Promise<void> {
      let count: number;
      try {
        ({ count } = await db.claim.updateMany({
          where: { id: claim.id, version: claim.version },
          data: { ...data, version: { increment: 1 } },
        }));
      } catch (err) {
        // The unique index "claims_one_live_per_beneficiary".
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new ConflictError("Another claim is already open or paid for this beneficiary.");
        }
        throw err;
      }
      if (count === 0) throw new ConflictError(STALE_CLAIM);
    },

    async createInfoRequest(input: {
      claimId: string;
      requestedById: string;
      message: string;
      createdAt: Date;
    }): Promise<void> {
      await db.infoRequest.create({ data: input });
    },

    /** How many claims each officer holds, by status. */
    async countByOfficer(statuses: ClaimStatus[]) {
      const rows = await db.claim.groupBy({
        by: ["assignedOfficerId", "status"],
        where: { status: { in: statuses }, assignedOfficerId: { not: null } },
        _count: true,
      });
      return rows.map((r) => ({ officerId: r.assignedOfficerId!, status: r.status, count: r._count }));
    },

    async countByStatus(): Promise<Map<ClaimStatus, number>> {
      const rows = await db.claim.groupBy({ by: ["status"], _count: true });
      return new Map(rows.map((r) => [r.status, r._count]));
    },

    /** How long officers take to decide. A decided claim that never had an officer was rejected by the system. */
    async decisionTimes() {
      const [row] = await db.$queryRaw<
        {
          count: number;
          averageSeconds: number | null;
          medianSeconds: number | null;
          automaticRejections: number;
        }[]
      >`
        WITH decided AS (
          SELECT EXTRACT(EPOCH FROM decided_at - submitted_at)::float8 AS seconds,
                 assigned_officer_id IS NOT NULL AS by_officer
          FROM claims WHERE decided_at IS NOT NULL
        )
        SELECT COUNT(*) FILTER (WHERE by_officer)::int AS "count",
               AVG(seconds) FILTER (WHERE by_officer) AS "averageSeconds",
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY seconds) FILTER (WHERE by_officer) AS "medianSeconds",
               COUNT(*) FILTER (WHERE NOT by_officer)::int AS "automaticRejections"
        FROM decided
      `;
      return row!;
    },

    /** A document, if its claim is in the caller's scope. */
    findDocumentInScope(scope: ClaimScope, documentId: string) {
      return db.claimDocument.findFirst({
        where: { id: documentId, claim: scopeToWhere(scope) },
        select: { id: true, claimId: true, storageKey: true, mimeType: true },
      });
    },

    /** Links claims that were waiting for this policy's death to be reported. Returns their ids. */
    async linkWaiting(policyNumber: string, policyId: string): Promise<string[]> {
      const rows = await db.claim.updateManyAndReturn({
        where: { policyNumberSubmitted: policyNumber, policyId: null, rejectionReason: null },
        data: { policyId },
        select: { id: true },
      });
      return rows.map((r) => r.id);
    },

    /** A new death certificate or ID replaces the current one, which is kept but marked superseded. */
    async addDocuments(claimId: string, uploadedById: string, documents: NewDocument[], at: Date) {
      const replaced = documents.map((d) => d.docType).filter((t) => t !== "SUPPORTING");
      await db.claimDocument.updateMany({
        where: { claimId, docType: { in: replaced }, supersededAt: null },
        data: { supersededAt: at },
      });
      await db.claimDocument.createMany({
        data: documents.map((d) => ({ ...d, claimId, uploadedById, uploadedAt: at })),
      });
    },

    async resolveInfoRequests(claimId: string, at: Date): Promise<void> {
      await db.infoRequest.updateMany({ where: { claimId, resolvedAt: null }, data: { resolvedAt: at } });
    },
  };
}

export type ClaimRepository = ReturnType<typeof createClaimRepository>;
