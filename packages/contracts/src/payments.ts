/** Códigos de métodos de pago: una sola lista para cobros, arqueo de caja y la portada. */
export const PAYMENT_METHODS = ["EFECTIVO", "TARJETA", "YAPE", "PLIN", "TRANSFERENCIA"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
