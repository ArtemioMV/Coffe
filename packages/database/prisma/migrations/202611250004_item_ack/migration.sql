ALTER TABLE "OrderItem" ADD COLUMN "acknowledgedAt" TIMESTAMPTZ(3);
ALTER TABLE "Notification" ADD COLUMN "itemId" TEXT;
CREATE INDEX "Notification_itemId_idx" ON "Notification"("itemId");
UPDATE "OrderItem" AS i SET "readyAt" = COALESCE(
  (SELECT MAX(h."createdAt") FROM "OrderHistory" h WHERE h."orderId" = i."orderId" AND h.status = 'READY'),
  o."createdAt"), "acknowledgedAt" = o."acknowledgedAt"
FROM "Order" o WHERE o.id = i."orderId" AND i.status = 'READY';
