-- Bloqueo del ingreso por PIN tras fallos seguidos (protección por cuenta contra fuerza bruta).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pinFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pinLockedUntil" TIMESTAMPTZ(3);
