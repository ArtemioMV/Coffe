-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'SUPERVISOR';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pinHash" TEXT;

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "endTime" TEXT,
ADD COLUMN     "imageUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "startTime" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "imageUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "visibleQR" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Product" ALTER COLUMN "station" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;
ALTER TABLE "Product" ALTER COLUMN "station" SET DEFAULT 'KITCHEN';

-- AlterTable
ALTER TABLE "DiningTable" ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'SALON',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "x" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "y" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "zoneId" TEXT;

-- AlterTable
ALTER TABLE "Attention" ADD COLUMN     "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discountReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tip" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN     "modifiers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "recipeSnapshot" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "OrderItem" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "allocation" JSONB;

-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "averageCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN     "isPreparation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "openingStock" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "balance" DECIMAL(14,3),
ADD COLUMN     "cost" DECIMAL(14,4),
ADD COLUMN     "referenceId" TEXT;

-- CreateTable
CREATE TABLE "DiningZone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DiningZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZoneAssignment" (
    "zoneId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "ZoneAssignment_pkey" PRIMARY KEY ("zoneId","userId")
);

-- CreateTable
CREATE TABLE "KitchenStation" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "KitchenStation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModifierGroup" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minimum" INTEGER NOT NULL DEFAULT 0,
    "maximum" INTEGER NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ModifierGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModifierOption" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceExtra" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "ingredientId" TEXT,
    "quantity" DECIMAL(14,3),
    "componentProductId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ModifierOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "document" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "received" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,4) NOT NULL,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreparationRecipe" (
    "preparationId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "PreparationRecipe_pkey" PRIMARY KEY ("preparationId","ingredientId")
);

-- CreateTable
CREATE TABLE "BusinessOperation" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "RestaurantSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentSeries" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DocumentSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssuedDocument" (
    "id" TEXT NOT NULL,
    "attentionId" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "customerDocument" TEXT NOT NULL DEFAULT '',
    "customerName" TEXT NOT NULL DEFAULT '',
    "total" DECIMAL(12,2) NOT NULL,
    "providerReference" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssuedDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationalAlert" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OperationalAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiningZone_name_key" ON "DiningZone"("name");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenStation_code_key" ON "KitchenStation"("code");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentSeries_series_key" ON "DocumentSeries"("series");

-- CreateIndex
CREATE UNIQUE INDEX "IssuedDocument_series_number_key" ON "IssuedDocument"("series", "number");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderItem_station_status_idx" ON "OrderItem"("station", "status");

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "DiningZone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZoneAssignment" ADD CONSTRAINT "ZoneAssignment_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "DiningZone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZoneAssignment" ADD CONSTRAINT "ZoneAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModifierGroup" ADD CONSTRAINT "ModifierGroup_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModifierOption" ADD CONSTRAINT "ModifierOption_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ModifierGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "KitchenStation" (id, code, name) VALUES ('c' || substr(md5('station_kitchen'),1,24), 'KITCHEN', 'Cocina'), ('c' || substr(md5('station_bar'),1,24), 'BAR', 'Barra');
INSERT INTO "DiningZone" (id, name) SELECT 'c' || substr(md5(zone),1,24), zone FROM "DiningTable" GROUP BY zone;
UPDATE "DiningTable" t SET "zoneId" = z.id FROM "DiningZone" z WHERE t.zone = z.name;
UPDATE "Ingredient" i SET "openingStock" = i.stock - COALESCE((SELECT SUM(m.quantity) FROM "StockMovement" m WHERE m."ingredientId" = i.id), 0);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "purchase_line_quantities" CHECK (quantity > 0 AND received >= 0 AND received <= quantity AND "unitCost" >= 0);
ALTER TABLE "ModifierGroup" ADD CONSTRAINT "modifier_selection_range" CHECK (minimum >= 0 AND maximum >= minimum AND maximum <= 20);
ALTER TABLE "Attention" ADD CONSTRAINT "account_discount_nonnegative" CHECK (discount >= 0 AND tip >= 0);
CREATE FUNCTION immutable_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Los movimientos de inventario son inmutables'; END $$;
CREATE TRIGGER stock_movement_immutable BEFORE UPDATE OR DELETE ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION immutable_stock_movement();
ALTER TABLE "Ingredient" DROP CONSTRAINT "ingredient_nonnegative_stock";
ALTER TABLE "Ingredient" ADD CONSTRAINT "ingredient_nonnegative_minimum" CHECK (minimum >= 0 AND "averageCost" >= 0);
