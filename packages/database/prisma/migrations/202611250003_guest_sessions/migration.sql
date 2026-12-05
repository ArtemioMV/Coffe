CREATE TABLE "GuestSession" (
  "id" TEXT NOT NULL PRIMARY KEY, "tokenHash" TEXT NOT NULL,
  "attentionId" TEXT NOT NULL REFERENCES "Attention"("id"), "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "GuestSession_tokenHash_key" ON "GuestSession"("tokenHash");
CREATE INDEX "GuestSession_attentionId_idx" ON "GuestSession"("attentionId");
