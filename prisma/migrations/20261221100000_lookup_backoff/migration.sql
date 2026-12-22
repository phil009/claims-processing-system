-- Name lookups back off per policy instead of being retried on every incoming event.
ALTER TABLE "death_settlements" ADD COLUMN "details_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "details_retry_at" TIMESTAMPTZ(3);

-- Lets only one lookup run at a time across server instances (see the model in schema.prisma).
CREATE TABLE "job_leases" (
    "name" TEXT NOT NULL,
    "holder" UUID NOT NULL,
    "held_until" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_leases_pkey" PRIMARY KEY ("name")
);

-- Same deny-all rule as every other table (see the init migration).
ALTER TABLE "job_leases" ENABLE ROW LEVEL SECURITY;
