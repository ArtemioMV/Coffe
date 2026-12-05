-- Facturación SUNAT: ambiente por documento, estado de envío para reconciliar y notas de crédito.
-- Solo agrega columnas e índices; no modifica datos existentes salvo el ambiente por defecto.

-- Ambiente en que se emitió ("beta" o "prod"). Un documento beta nunca se envía a producción.
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "environment" TEXT NOT NULL DEFAULT 'beta';
-- Intentos de envío realizados, momento del primer envío y próxima acción programada.
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "sendAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "sentAt" TIMESTAMPTZ(3);
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "nextAttemptAt" TIMESTAMPTZ(3);
-- Bloqueo corto para que dos procesos no envíen el mismo comprobante a la vez.
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMPTZ(3);
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
-- Nota de crédito: documento afectado y motivo (catálogo 09 de SUNAT).
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "relatedDocumentId" TEXT;
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "noteReasonCode" TEXT;
ALTER TABLE "IssuedDocument" ADD COLUMN IF NOT EXISTS "noteReason" TEXT;

DO $$ BEGIN
  ALTER TABLE "IssuedDocument" ADD CONSTRAINT "IssuedDocument_relatedDocumentId_fkey"
    FOREIGN KEY ("relatedDocumentId") REFERENCES "IssuedDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Cola de trabajo del worker: documentos por enviar o por confirmar, en orden de próxima acción.
CREATE INDEX IF NOT EXISTS "IssuedDocument_status_nextAttemptAt_idx" ON "IssuedDocument"("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "IssuedDocument_relatedDocumentId_idx" ON "IssuedDocument"("relatedDocumentId");
-- Una sola nota de crédito activa por documento (anulación total).
CREATE UNIQUE INDEX IF NOT EXISTS "IssuedDocument_one_credit_note"
  ON "IssuedDocument"("relatedDocumentId")
  WHERE "relatedDocumentId" IS NOT NULL AND "status" <> 'REJECTED';
