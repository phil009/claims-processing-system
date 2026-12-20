import { randomUUID } from "node:crypto";
import type { DocumentType } from "@/generated/prisma/client";
import type { FileClaimInput, InfoResponseInput } from "@/lib/validation/claims";
import { claimScopeFor, requireRole } from "../domain/access-policy";
import { systemActor, type UserActor } from "../domain/actor";
import { todayInLagos } from "../domain/calendar";
import { checkCoverage } from "../domain/coverage";
import {
  InvalidTransitionError,
  NotFoundError,
  TooManyRequestsError,
  ValidationError,
} from "../domain/errors";
import { notificationFor } from "../domain/notification";
import type { Logger } from "../logger";
import type { Repositories, UnitOfWork } from "../repositories";
import type { NewDocument } from "../repositories/claim.repository";
import type { FileStorage } from "../storage/file-storage";
import { validateUpload, type ValidatedFile } from "../storage/file-validation";
import { transitionClaim } from "./claim-transition";

/** Enough for a mistyped number, too few to go looking for other people's policies. */
export const MAX_CLAIMS_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const DOCUMENT_TYPES = {
  deathCertificate: "DEATH_CERTIFICATE",
  claimantId: "CLAIMANT_ID",
  supporting: "SUPPORTING",
} as const satisfies Record<string, DocumentType>;
type DocumentField = keyof typeof DOCUMENT_TYPES;

export interface FiledClaim {
  id: string;
  reference: string;
  status: "SUBMITTED" | "REJECTED";
}

export function createClaimFilingService(deps: {
  repos: Repositories;
  uow: UnitOfWork;
  storage: FileStorage;
  logger: Logger;
  clock: () => Date;
}) {
  const { repos, uow, storage, logger, clock } = deps;

  async function validateAll(files: Partial<Record<DocumentField, File>>) {
    const validated: { docType: DocumentType; file: ValidatedFile }[] = [];
    for (const field of Object.keys(DOCUMENT_TYPES) as DocumentField[]) {
      const file = files[field];
      if (file) validated.push({ docType: DOCUMENT_TYPES[field], file: await validateUpload(field, file) });
    }
    return validated;
  }

  /** Uploads first, then saves. If saving fails, the uploads are removed, so no document is left behind. */
  async function withUploads<T>(
    files: { docType: DocumentType; file: ValidatedFile }[],
    save: (documents: NewDocument[]) => Promise<T>,
  ): Promise<T> {
    const uploaded: NewDocument[] = [];
    try {
      for (const { docType, file } of files) {
        const storageKey = `claims/${randomUUID()}.${file.extension}`;
        await storage.put(storageKey, file.bytes, file.mimeType);
        const { filename: originalFilename, mimeType, sizeBytes, sha256 } = file;
        uploaded.push({ docType, storageKey, originalFilename, mimeType, sizeBytes, sha256 });
      }
      return await save(uploaded);
    } catch (err) {
      await discard(uploaded);
      throw err;
    }
  }

  async function discard(documents: NewDocument[]) {
    if (documents.length === 0) return;
    await storage
      .remove(documents.map((d) => d.storageKey))
      .catch((err: unknown) => logger.error({ err }, "could not remove unused uploads"));
  }

  return {
    /**
     * Files a claim. If the policy clearly does not cover it, the claim is still recorded but rejected
     * at once with a reason, and its documents are not kept: nobody will need to read them.
     */
    async fileClaim(actorInput: UserActor | null, input: FileClaimInput): Promise<FiledClaim> {
      const actor = requireRole(actorInput, ["CLAIMANT"]);
      const now = clock();
      const { policyNumber, dateOfDeath } = input;
      if (dateOfDeath > todayInLagos(now)) {
        throw new ValidationError([{ path: "dateOfDeath", message: "The date cannot be in the future." }]);
      }
      const files = await validateAll(input);
      const recent = await repos.claims.countFiledSince(actor.id, new Date(now.getTime() - DAY_MS));
      if (recent >= MAX_CLAIMS_PER_DAY) {
        throw new TooManyRequestsError("You have filed too many claims today. Please try again tomorrow.");
      }

      const coverageNow = async (r: Repositories) => {
        const policy = await r.policies.findForCoverage(policyNumber);
        return { policy, coverage: checkCoverage({ policyNumber, policy, dateOfDeath }) };
      };
      const { coverage: early } = await coverageNow(repos);

      return withUploads(early.outcome === "REJECTED" ? [] : files, async (documents) => {
        const claim = await uow(async (tx): Promise<FiledClaim> => {
          // Checked again under the lock: a death may have been reported during the upload.
          await tx.policies.lockPolicyNumber(policyNumber);
          const { policy, coverage } = await coverageNow(tx);
          const created = await tx.claims.create({
            claimantId: actor.id,
            policyNumber,
            // Left empty while we wait for the death to be confirmed. `linkWaiting` fills it in.
            policyId: coverage.outcome === "AWAITING_CONFIRMATION" ? null : (policy?.id ?? null),
            dateOfDeath,
            submittedAt: now,
          });
          await tx.audit.append({
            actor,
            action: "claim.filed",
            entityType: "claim",
            entityId: created.id,
            after: { status: "SUBMITTED", coverage: coverage.outcome },
          });
          const { id, reference } = created;
          const message = notificationFor("SUBMITTED", null);
          await tx.notifications.createForClaimant(id, { ...message, status: "SUBMITTED", at: now });

          if (coverage.outcome === "REJECTED") {
            await transitionClaim(tx, created, {
              to: "REJECTED",
              actor: systemActor("coverage-check"),
              reason: coverage.reason,
              at: new Date(now.getTime() + 1), // after SUBMITTED in the timeline
            });
            return { id, reference, status: "REJECTED" };
          }
          if (documents.length === 0) {
            // Cover changed between the two checks, so nothing was uploaded.
            throw new InvalidTransitionError("This policy has just changed. Please file again.");
          }
          await tx.claims.addDocuments(id, actor.id, documents, now);
          return { id, reference, status: "SUBMITTED" };
        });
        if (claim.status === "REJECTED") await discard(documents);
        return claim;
      });
    },

    /** Answers a request for more information. The claim goes back to the officer. */
    async respondToInfoRequest(
      actorInput: UserActor | null,
      claimId: string,
      input: InfoResponseInput,
    ): Promise<{ status: "UNDER_REVIEW" }> {
      const actor = requireRole(actorInput, ["CLAIMANT"]);
      const scope = claimScopeFor(actor);
      const claim = await repos.claims.findByIdInScope(scope, claimId);
      if (!claim) throw new NotFoundError("Claim");
      if (claim.status !== "MORE_INFO_NEEDED") {
        throw new InvalidTransitionError("We are not waiting for documents on this claim.");
      }
      const files = await validateAll(input);

      return withUploads(files, (documents) =>
        uow(async (tx) => {
          const now = clock();
          await transitionClaim(tx, claim, { to: "UNDER_REVIEW", actor, at: now });
          await tx.claims.addDocuments(claimId, actor.id, documents, now);
          await tx.claims.resolveInfoRequests(claimId, now);
          await tx.audit.append({
            actor,
            action: "claim.documents_added",
            entityType: "claim",
            entityId: claimId,
            after: { types: documents.map((d) => d.docType) },
          });
          return { status: "UNDER_REVIEW" as const };
        }),
      );
    },
  };
}

export type ClaimFilingService = ReturnType<typeof createClaimFilingService>;
