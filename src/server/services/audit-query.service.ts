import type { Prisma } from "@/generated/prisma/client";
import type { AuditListQuery } from "@/lib/validation/oversight";
import { requireRole } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import type { Repositories } from "../repositories";
import type { Paged } from "./claim-query.service";

export interface AuditEntryDto {
  id: string;
  at: string;
  /** A person's name, or null for the system. */
  actor: string | null;
  actorRole: string;
  action: string;
  subject: { label: string; claimId: string | null };
  changes: { field: string; before: string | null; after: string | null }[];
}

/** Entries hold ids, never names, because they can never be erased. Names are looked up to show them. */
const REFERENCES = { officerId: "officer", beneficiaryId: "beneficiary" } as const;
const isReference = (key: string): key is keyof typeof REFERENCES => key in REFERENCES;

export function createAuditQueryService(deps: { repos: Repositories }) {
  const { repos } = deps;
  return {
    async list(actor: UserActor | null, query: AuditListQuery): Promise<Paged<AuditEntryDto>> {
      requireRole(actor, ["ADMIN"]);
      const { page, pageSize, action, claim: claimReference } = query;
      const { rows, total } = await repos.audit.list({
        action,
        claimReference,
        skip: (page - 1) * pageSize,
        take: pageSize,
      });

      const values = rows.flatMap((r) => [asObject(r.before), asObject(r.after)]);
      const ids = (key: keyof typeof REFERENCES) =>
        values.map((v) => v[key]).filter((v): v is string => typeof v === "string");
      const names = await repos.audit.findNames({
        claimIds: rows.filter((r) => r.entityType === "claim").map((r) => r.entityId),
        policyIds: rows.filter((r) => r.entityType === "policy").map((r) => r.entityId),
        userIds: ids("officerId"),
        beneficiaryIds: ids("beneficiaryId"),
      });

      const show = (key: string, value: unknown): string | null => {
        if (value === null || value === undefined) return null;
        if (Array.isArray(value)) return value.join(", ");
        const text = typeof value === "object" ? JSON.stringify(value) : String(value);
        return isReference(key) ? (names.get(text) ?? text) : text;
      };
      const items = rows.map((r): AuditEntryDto => {
        const before = asObject(r.before);
        const after = asObject(r.after);
        return {
          id: r.id,
          at: r.createdAt.toISOString(),
          actor: r.actor?.fullName ?? null,
          actorRole: r.actorRole,
          action: r.action,
          subject: {
            label: names.get(r.entityId) ?? r.entityId,
            claimId: r.entityType === "claim" ? r.entityId : null,
          },
          changes: [...new Set([...Object.keys(before), ...Object.keys(after)])].map((key) => ({
            field: isReference(key) ? REFERENCES[key] : key,
            before: show(key, before[key]),
            after: show(key, after[key]),
          })),
        };
      });
      return { items, page, pageSize, total };
    },
  };
}

const asObject = (value: Prisma.JsonValue): Prisma.JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};

export type AuditQueryService = ReturnType<typeof createAuditQueryService>;
