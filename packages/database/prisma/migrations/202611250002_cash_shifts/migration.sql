CREATE TABLE "CashShift" (
  "id" TEXT NOT NULL PRIMARY KEY, "actorId" TEXT NOT NULL,
  "opening" DECIMAL(12,2) NOT NULL CHECK ("opening" >= 0),
  "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMPTZ(3), "version" INTEGER NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT NOT NULL, "expected" JSONB, "counted" JSONB, "difference" JSONB
);
CREATE UNIQUE INDEX "CashShift_idempotencyKey_key" ON "CashShift"("idempotencyKey");
CREATE UNIQUE INDEX "CashShift_one_open" ON "CashShift"("actorId") WHERE "closedAt" IS NULL;
CREATE INDEX "CashShift_actorId_closedAt_idx" ON "CashShift"("actorId", "closedAt");
ALTER TABLE "Payment" ADD COLUMN "shiftId" TEXT REFERENCES "CashShift"("id");
CREATE INDEX "Payment_shiftId_idx" ON "Payment"("shiftId");
