import { claimScopeFor, requireActor } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import { NotFoundError } from "../domain/errors";
import type { Repositories } from "../repositories";
import type { FileStorage } from "../storage/file-storage";

/** Long enough to open the file, too short to be worth passing on. */
const LINK_SECONDS = 60;

export function createDocumentService(deps: { repos: Repositories; storage: FileStorage }) {
  const { repos, storage } = deps;
  return {
    /** A short-lived link to a document on a claim the caller may see. Every link is audited. */
    async getLink(
      actorInput: UserActor | null,
      documentId: string,
    ): Promise<{ url: string; mimeType: string }> {
      const actor = requireActor(actorInput);
      const document = await repos.claims.findDocumentInScope(claimScopeFor(actor), documentId);
      if (!document) throw new NotFoundError("Document");
      const url = await storage.signedUrl(document.storageKey, LINK_SECONDS);
      await repos.audit.append({
        actor,
        action: "document.viewed",
        entityType: "claim",
        entityId: document.claimId,
        after: { documentId },
      });
      return { url, mimeType: document.mimeType };
    },
  };
}

export type DocumentService = ReturnType<typeof createDocumentService>;
