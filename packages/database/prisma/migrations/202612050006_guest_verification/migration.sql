-- Sesión QR verificada: se marca cuando el personal confirma un pedido enviado desde ella.
-- Aditiva: las sesiones existentes quedan sin verificar (duran 4 h; el siguiente pedido confirmado las verifica).
ALTER TABLE "GuestSession" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMPTZ(3);

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "guestSessionId" TEXT;
CREATE INDEX IF NOT EXISTS "Order_guestSessionId_idx" ON "Order"("guestSessionId");
ALTER TABLE "Order" ADD CONSTRAINT "Order_guestSessionId_fkey"
  FOREIGN KEY ("guestSessionId") REFERENCES "GuestSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
