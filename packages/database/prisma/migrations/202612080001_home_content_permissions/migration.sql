-- Portada editable y permisos por rol: tablas nuevas de una sola fila, sin tocar datos existentes.
CREATE TABLE "HomeContent" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "HomeContent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RolePermissions" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "RolePermissions_pkey" PRIMARY KEY ("id")
);
