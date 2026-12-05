CREATE TYPE "AccountStatus" AS ENUM ('OPEN', 'BILL_REQUESTED', 'PAID', 'CLOSED');
ALTER TABLE "Attention" ADD COLUMN "status" "AccountStatus" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "requestedAt" TIMESTAMPTZ(3), ADD COLUMN "paidAt" TIMESTAMPTZ(3);
UPDATE "Attention" SET "status" = 'CLOSED' WHERE "closedAt" IS NOT NULL;

ALTER TABLE "OrderItem" ADD COLUMN "status" "OrderStatus" NOT NULL DEFAULT 'AWAITING_WAITER',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "preparedAt" TIMESTAMPTZ(3), ADD COLUMN "readyAt" TIMESTAMPTZ(3),
  ADD COLUMN "deliveredAt" TIMESTAMPTZ(3), ADD COLUMN "cancelledAt" TIMESTAMPTZ(3),
  ADD COLUMN "cancelReason" TEXT NOT NULL DEFAULT '';
UPDATE "OrderItem" AS i SET "status" = o."status" FROM "Order" AS o WHERE i."orderId" = o.id;
CREATE INDEX "OrderItem_station_status_idx" ON "OrderItem"("station", "status");
ALTER TABLE "StockMovement" ADD COLUMN "itemId" TEXT;
CREATE INDEX "StockMovement_itemId_idx" ON "StockMovement"("itemId");
