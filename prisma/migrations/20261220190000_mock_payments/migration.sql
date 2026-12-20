-- The mock payment provider's own records (see the model in schema.prisma).
CREATE TABLE "mock_payments" (
    "id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "failure_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mock_payments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "mock_payments_idempotency_key_key" ON "mock_payments"("idempotency_key");

-- Same deny-all rule as every other table (see the init migration).
ALTER TABLE "mock_payments" ENABLE ROW LEVEL SECURITY;
