import { requireActor } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import type { ClaimStatus } from "../domain/claim-state-machine";
import type { EmailSender } from "../email/sender";
import type { Logger } from "../logger";
import type { Repositories } from "../repositories";

const SHOWN = 50;
const EMAILS_PER_RUN = 20;
/**
 * Older news is not emailed. This is also how long Resend remembers an idempotency key, so an email
 * is never tried again after a repeat could be delivered twice.
 */
const EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface NotificationsDto {
  items: {
    id: string;
    status: ClaimStatus;
    title: string;
    body: string;
    createdAt: string;
    read: boolean;
    claim: { id: string; reference: string };
  }[];
  unread: number;
}

/** Notifications are written by `transitionClaim`. This reads them, and passes them on by email. */
export function createNotificationService(deps: {
  repos: Repositories;
  email: EmailSender | null;
  appUrl: string;
  logger: Logger;
  clock: () => Date;
}) {
  const { repos, email, appUrl, logger, clock } = deps;
  return {
    emailEnabled: email !== null,

    async list(actorInput: UserActor | null): Promise<NotificationsDto> {
      const actor = requireActor(actorInput);
      const [rows, unread] = await Promise.all([
        repos.notifications.listForUser(actor.id, SHOWN),
        repos.notifications.countUnread(actor.id),
      ]);
      const items = rows.map((n) => ({
        id: n.id,
        status: n.type as ClaimStatus,
        title: n.title,
        body: n.body,
        createdAt: n.createdAt.toISOString(),
        read: n.readAt !== null,
        claim: n.claim!,
      }));
      return { items, unread };
    },

    countUnread(actorInput: UserActor | null): Promise<number> {
      return repos.notifications.countUnread(requireActor(actorInput).id);
    },

    /** Marks everything up to the newest one the person was shown. */
    async markRead(actorInput: UserActor | null, upTo: Date): Promise<void> {
      await repos.notifications.markRead(requireActor(actorInput).id, upTo, clock());
    },

    /**
     * Emails whatever has not been emailed yet. Runs after the response, so a slow or broken email
     * provider cannot hold up a claim. Email is not private, so it says only that there is news.
     */
    async sendEmails(): Promise<void> {
      if (!email) return;
      const since = new Date(clock().getTime() - EMAIL_WINDOW_MS);
      for (const { id, title, user, claim } of await repos.notifications.listUnsent(since, EMAILS_PER_RUN)) {
        try {
          const result = await email.send({
            idempotencyKey: id,
            to: user.email,
            subject: `LifeCore Claims: news about claim ${claim?.reference ?? ""}`.trim(),
            text: `${title}.\n\nClaim ${claim?.reference ?? ""}\nSign in to see the details: ${appUrl}\n`,
          });
          await repos.notifications.setEmailStatus(id, result === "sent" ? "SENT" : "FAILED");
        } catch (err) {
          logger.warn({ err, notificationId: id }, "email not sent; will retry");
        }
      }
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
