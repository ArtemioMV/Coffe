export type Option = { id?: string; name: string; priceExtra: string; ingredientId: string | null; quantity: string | null; componentProductId: string | null };
export type Group = { id?: string; name: string; minimum: number; maximum: number; options: Option[] };
export type AdvancedProduct = { id: string; name: string; description: string; price: string; categoryId: string; station: string; active: boolean; available: boolean; imageUrl: string; allergens: string[]; tags: string[]; estimatedMinutes: number | null; visibleQR: boolean; version: number; groups: Group[] };
export type Meta = {
  zones: { id: string; name: string; position: number; version: number; active: boolean; assignments: { userId: string }[] }[];
  stations: { id: string; code: string; name: string; active: boolean; version: number }[];
  suppliers: { id: string; name: string; document: string; contact: string; active: boolean; version: number }[];
  purchases: { id: string; version: number; status: string; createdAt?: string; supplier: { name: string }; lines: { id: string; ingredientId: string; quantity: string; received: string; unitCost: string }[] }[];
  ingredients: { id: string; name: string; unit: string; stock: string; minimum: string; averageCost: string; version: number; isPreparation: boolean }[];
  preparations: { preparationId: string; ingredientId: string; quantity: string }[];
  categories: { id: string; name: string; position: number; active: boolean; startTime: string | null; endTime: string | null; version: number }[];
  products: AdvancedProduct[];
  users: { id: string; name: string; email: string; role: string; active: boolean }[];
  series: { id: string; type: string; series: string; sequence: number }[];
};
/** Devuelve true si se guardó (para cerrar el panel del formulario); el aviso de resultado lo muestra el panel. */
export type Execute = (path: string, data: unknown, method?: string, key?: string) => Promise<boolean>;
