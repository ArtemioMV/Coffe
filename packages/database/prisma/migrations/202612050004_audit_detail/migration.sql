-- Auditoría detallada: contexto opcional de cada acción (sin secretos).
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "detail" JSONB;
