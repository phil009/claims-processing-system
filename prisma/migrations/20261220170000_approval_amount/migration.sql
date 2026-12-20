-- Who a claimant is gets confirmed on their claim (claims.beneficiary_id), so this link is not needed.
-- Dropping the column also drops its foreign key and indexes.
ALTER TABLE "beneficiaries" DROP COLUMN "user_id";
CREATE INDEX "beneficiaries_policy_id_idx" ON "beneficiaries"("policy_id");

ALTER TABLE "claims" ADD COLUMN "approved_amount_minor" BIGINT;
-- An approved claim always has something to pay.
ALTER TABLE "claims" ADD CONSTRAINT "claims_approved_amount_positive" CHECK ("approved_amount_minor" > 0);
