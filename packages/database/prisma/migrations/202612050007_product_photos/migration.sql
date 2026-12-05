CREATE TABLE "ProductPhoto" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "ProductPhoto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductPhoto_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProductPhoto_productId_key" ON "ProductPhoto"("productId");
