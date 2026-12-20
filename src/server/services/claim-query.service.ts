import { claimScopeFor, requireActor } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import { NotFoundError } from "../domain/errors";
import type {
  ClaimDetailRecord,
  ClaimRepository,
  ClaimSummaryRecord,
} from "../repositories/claim.repository";
import type { ClaimListQuery } from "@/lib/validation/claims";

export interface ClaimSummaryDto {
  id: string;
  reference: string;
  status: ClaimSummaryRecord["status"];
  policyNumber: string;
  dateOfDeath: string;
  submittedAt: string;
  decidedAt: string | null;
  /** Staff-only fields: omitted for claimants (data minimisation). */
  version?: number;
  claimant?: { id: string; fullName: string };
  assignedOfficer?: { id: string; fullName: string } | null;
}

export interface ClaimDocumentDto {
  id: string;
  type: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  /** A newer upload has taken its place. Only staff see these. */
  replaced: boolean;
}

export interface ClaimDetailDto extends ClaimSummaryDto {
  /** The death has not been confirmed to us yet, so the claim is not linked to a policy. */
  awaitingConfirmation: boolean;
  timeline: { status: ClaimSummaryDto["status"]; at: string; reason: string | null; changedBy?: string }[];
  documents: ClaimDocumentDto[];
  /** What the officer is asking for, while the claim is in MORE_INFO_NEEDED. */
  infoRequest: string | null;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

function toDto(actor: UserActor, c: ClaimSummaryRecord): ClaimSummaryDto {
  const base: ClaimSummaryDto = {
    id: c.id,
    reference: c.reference,
    status: c.status,
    policyNumber: c.policyNumberSubmitted,
    dateOfDeath: c.dateOfDeath.toISOString().slice(0, 10),
    submittedAt: c.submittedAt.toISOString(),
    decidedAt: c.decidedAt?.toISOString() ?? null,
  };
  if (actor.role === "CLAIMANT") return base;
  return { ...base, version: c.version, claimant: c.claimant, assignedOfficer: c.assignedOfficer };
}

/** Reasons written for the claimant. An approval reason is an internal note. */
const REASON_SHOWN_TO_CLAIMANT = new Set(["REJECTED", "MORE_INFO_NEEDED"]);

function toDetailDto(actor: UserActor, c: ClaimDetailRecord): ClaimDetailDto {
  const isStaff = actor.role !== "CLAIMANT";
  return {
    ...toDto(actor, c),
    awaitingConfirmation: c.policyId === null && !c.decidedAt,
    timeline: c.statusHistory.map((h) => ({
      status: h.toStatus,
      at: h.changedAt.toISOString(),
      reason: isStaff || REASON_SHOWN_TO_CLAIMANT.has(h.toStatus) ? h.reason : null,
      ...(isStaff ? { changedBy: h.changedBy?.fullName ?? "System" } : {}),
    })),
    documents: c.documents
      .filter((d) => isStaff || !d.supersededAt)
      .map((d) => ({
        id: d.id,
        type: d.docType,
        filename: d.originalFilename,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        uploadedAt: d.uploadedAt.toISOString(),
        replaced: d.supersededAt !== null,
      })),
    infoRequest: c.status === "MORE_INFO_NEEDED" ? (c.infoRequests[0]?.message ?? null) : null,
  };
}

export function createClaimQueryService(deps: { claims: ClaimRepository }) {
  return {
    async listClaims(actor: UserActor | null, query: ClaimListQuery): Promise<Paged<ClaimSummaryDto>> {
      const a = requireActor(actor);
      const { items, total } = await deps.claims.listInScope(claimScopeFor(a), {
        status: query.status,
        unassignedQueue: query.queue === "unassigned",
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      });
      return { items: items.map((c) => toDto(a, c)), page: query.page, pageSize: query.pageSize, total };
    },

    async getClaim(actor: UserActor | null, claimId: string): Promise<ClaimDetailDto> {
      const a = requireActor(actor);
      const claim = await deps.claims.findDetailInScope(claimScopeFor(a), claimId);
      if (!claim) throw new NotFoundError("Claim");
      return toDetailDto(a, claim);
    },
  };
}

export type ClaimQueryService = ReturnType<typeof createClaimQueryService>;
