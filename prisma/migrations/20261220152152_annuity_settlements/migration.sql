-- CreateEnum
CREATE TYPE "annuity_phase" AS ENUM ('SAVING', 'INCOME');

-- AlterEnum
ALTER TYPE "policy_status" ADD VALUE 'TERMINATED';

-- AlterTable
ALTER TABLE "beneficiaries"
ADD COLUMN     "relationship" TEXT,
ADD COLUMN     "share_bps" INTEGER,
ALTER COLUMN "full_name" DROP NOT NULL;

-- Percent to basis points. Dropping the old column also drops its CHECK.
UPDATE "beneficiaries" SET "share_bps" = ("share_percent" * 100)::INTEGER;
ALTER TABLE "beneficiaries" ALTER COLUMN "share_bps" SET NOT NULL, DROP COLUMN "share_percent";

-- AlterTable
ALTER TABLE "customers" ALTER COLUMN "full_name" DROP NOT NULL,
ALTER COLUMN "date_of_birth" DROP NOT NULL,
ALTER COLUMN "kyc_status" SET DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "policies" ALTER COLUMN "sum_assured_minor" DROP NOT NULL,
ALTER COLUMN "coverage_start_date" DROP NOT NULL;

-- CreateTable
CREATE TABLE "death_settlements" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "date_of_death" DATE NOT NULL,
    "phase" "annuity_phase" NOT NULL,
    "contributions_minor" BIGINT NOT NULL,
    "contributions_after_death_minor" BIGINT NOT NULL,
    "fund_value_minor" BIGINT,
    "income_paid_minor" BIGINT NOT NULL,
    "income_owed_minor" BIGINT NOT NULL,
    "income_overpaid_minor" BIGINT NOT NULL,
    "payments_in_flight" INTEGER NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details_fetched_at" TIMESTAMPTZ(3),

    CONSTRAINT "death_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "annuity_events" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "policy_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "annuity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "death_settlements_policy_id_key" ON "death_settlements"("policy_id");

-- CreateIndex
CREATE UNIQUE INDEX "death_settlements_event_id_key" ON "death_settlements"("event_id");

-- CreateIndex
CREATE INDEX "annuity_events_policy_id_type_idx" ON "annuity_events"("policy_id", "type");

-- AddForeignKey
ALTER TABLE "death_settlements" ADD CONSTRAINT "death_settlements_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "death_settlements" ADD CONSTRAINT "death_settlements_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "annuity_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written additions (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

ALTER TABLE "beneficiaries" ADD CONSTRAINT "beneficiaries_share_range" CHECK ("share_bps" BETWEEN 1 AND 10000);

-- Only an annuity may lack a sum assured and a start date.
ALTER TABLE "policies" ADD CONSTRAINT "policies_terms_required" CHECK (
  "product_type" = 'DEFERRED_ANNUITY'
  OR ("sum_assured_minor" IS NOT NULL AND "coverage_start_date" IS NOT NULL)
);

ALTER TABLE "death_settlements" ADD CONSTRAINT "death_settlements_figures" CHECK (
  "contributions_minor" >= 0 AND "contributions_after_death_minor" >= 0 AND "income_paid_minor" >= 0
  AND "income_owed_minor" >= 0 AND "income_overpaid_minor" >= 0 AND "payments_in_flight" >= 0
  AND ("phase" = 'INCOME' OR "fund_value_minor" IS NOT NULL)
  AND ("fund_value_minor" IS NULL OR "fund_value_minor" >= 0)
);

-- A rejected claim may be filed again. "rejection_reason" is used rather than the status because a
-- rejected claim can later be closed.
--   One live claim per claimant and policy number:
CREATE UNIQUE INDEX "claims_one_live_per_claimant_policy"
  ON "claims" ("claimant_id", "policy_number_submitted") WHERE "rejection_reason" IS NULL;
--   One live claim per confirmed beneficiary, so a share can never be paid twice:
CREATE UNIQUE INDEX "claims_one_live_per_beneficiary"
  ON "claims" ("beneficiary_id") WHERE "rejection_reason" IS NULL;

-- Claim references: LC-2026-001000, LC-2026-001001, …
CREATE SEQUENCE "claim_reference_seq" START 1000;

-- Same deny-all rule as every other table (see the init migration).
ALTER TABLE "death_settlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "annuity_events" ENABLE ROW LEVEL SECURITY;
