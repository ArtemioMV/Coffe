import type { PanelArea, RoleName } from "@restaurant/contracts";

export const roleNames: Record<RoleName, string> = {
  ADMIN: "Administración",
  SUPERVISOR: "Supervisión",
  WAITER: "Mozo",
  KITCHEN: "Cocina / barra",
  CASHIER: "Caja",
  CUSTOMER: "Cliente"
};

/** Nombre de cada sección del panel: menú, encabezado y editor de permisos. */
export const areaNames: Record<PanelArea, string> = {
  cash: "Caja",
  orders: "Pedidos",
  tables: "Mesas y QR",
  catalog: "Carta",
  inventory: "Inventario",
  feedback: "Te escuchamos",
  social: "Portada y redes",
  users: "Usuarios",
  reports: "Reportes",
  operations: "Gestión del restaurante",
  profile: "Mi perfil"
};
