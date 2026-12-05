ALTER TABLE "OutboxEvent" ADD COLUMN "leasedUntil" TIMESTAMPTZ(3);
CREATE INDEX "OutboxEvent_processedAt_leasedUntil_createdAt_idx" ON "OutboxEvent"("processedAt", "leasedUntil", "createdAt");
ALTER TABLE "Refund" ADD CONSTRAINT "refund_positive" CHECK (amount > 0 AND "pointsReversed" >= 0);
ALTER TABLE "Attention" ADD CONSTRAINT "account_service_charge_positive" CHECK ("serviceCharge" >= 0);
