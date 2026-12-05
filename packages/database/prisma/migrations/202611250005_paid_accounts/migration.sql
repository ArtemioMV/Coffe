-- Recuperar el estado de las atenciones históricas ya saldadas sin modificar sus pagos.
UPDATE "Attention" a
SET status = 'PAID', "paidAt" = (
  SELECT MAX(p."createdAt") FROM "Payment" p JOIN "Order" o ON o.id = p."orderId" WHERE o."attentionId" = a.id
)
WHERE a."closedAt" IS NULL AND a.status = 'OPEN'
AND EXISTS (SELECT 1 FROM "Order" o WHERE o."attentionId" = a.id AND o.status IN ('PENDING', 'PREPARING', 'READY', 'DELIVERED'))
AND NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."attentionId" = a.id AND o.status = 'AWAITING_WAITER')
AND (SELECT SUM(o.total) FROM "Order" o WHERE o."attentionId" = a.id AND o.status IN ('PENDING', 'PREPARING', 'READY', 'DELIVERED'))
  = COALESCE((SELECT SUM(p.amount) FROM "Payment" p JOIN "Order" o ON o.id = p."orderId" WHERE o."attentionId" = a.id), 0);
