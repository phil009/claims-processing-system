import "server-only";
import { createHttpAnnuityDirectory, type AnnuityDirectory } from "./annuity/directory";
import { getPrisma } from "./db";
import { createResendSender } from "./email/resend";
import type { EmailSender } from "./email/sender";
import { serverEnv } from "./env";
import { logger, type Logger } from "./logger";
import type { PaymentGateway } from "./payments/gateway";
import { createMockPaymentGateway } from "./payments/mock-gateway";
import { createMockWebhookSender } from "./payments/mock-webhook-sender";
import { createRepositories, type Repositories, type UnitOfWork } from "./repositories";
import { createAnnuityEventsService } from "./services/annuity-events.service";
import { createAssignmentService } from "./services/assignment.service";
import { createAuditQueryService } from "./services/audit-query.service";
import { createClaimFilingService } from "./services/claim-filing.service";
import { createClaimQueryService } from "./services/claim-query.service";
import { createClaimReviewService } from "./services/claim-review.service";
import { createDocumentService } from "./services/document.service";
import { createMetricsService } from "./services/metrics.service";
import { createNotificationService } from "./services/notification.service";
import { createPayoutService } from "./services/payout.service";
import type { FileStorage } from "./storage/file-storage";
import { createSupabaseStorage } from "./storage/supabase-storage";
import type { PrismaClient } from "@/generated/prisma/client";

/** Everything outside the application, so tests can replace it. */
export interface Dependencies {
  prisma: PrismaClient;
  storage: FileStorage;
  directory: AnnuityDirectory;
  payments: PaymentGateway;
  /** Null when no email provider is set up. Notifications in the app work either way. */
  email: EmailSender | null;
  appUrl: string;
  logger: Logger;
  clock: () => Date;
  sleep: (ms: number) => Promise<void>;
}

/** Composition root: the only place that wires implementations together. Tests call it with fakes. */
export function createContainer({ prisma, ...external }: Dependencies) {
  const repos = createRepositories(prisma);
  const uow: UnitOfWork = (work) => prisma.$transaction((tx) => work(createRepositories(tx)));
  const shared = { ...external, repos, uow };
  return {
    repos,
    services: {
      claimQueries: createClaimQueryService({ claims: repos.claims }),
      claimFiling: createClaimFilingService(shared),
      annuityEvents: createAnnuityEventsService(shared),
      assignment: createAssignmentService(shared),
      claimReview: createClaimReviewService(shared),
      payouts: createPayoutService(shared),
      notifications: createNotificationService(shared),
      auditLog: createAuditQueryService(shared),
      metrics: createMetricsService(shared),
      documents: createDocumentService(shared),
    },
  };
}

export type Container = ReturnType<typeof createContainer>;
export type Services = Container["services"];
export type { Repositories };

let container: Container | undefined;

export function getContainer(): Container {
  if (!container) {
    const env = serverEnv();
    container = createContainer({
      prisma: getPrisma(),
      storage: createSupabaseStorage(),
      directory: createHttpAnnuityDirectory({ baseUrl: env.ANNUITY_API_URL, secret: env.CLAIMS_API_SECRET }),
      payments: createMockPaymentGateway({
        prisma: getPrisma(),
        mode: env.MOCK_PAYMENT_MODE,
        deliver: createMockWebhookSender({
          url: new URL("/api/webhooks/payments", env.APP_URL).href,
          secret: env.PAYMENT_WEBHOOK_SECRET,
          logger,
        }),
      }),
      email: env.RESEND_API_KEY
        ? createResendSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM })
        : null,
      appUrl: env.APP_URL,
      logger,
      clock: () => new Date(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
  }
  return container;
}
