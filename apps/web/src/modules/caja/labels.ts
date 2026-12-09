/** Nombres en pantalla de los códigos de caja: una sola fuente para caja, documentos, gestión y reportes. */

export const paymentMethods = [
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "YAPE", label: "Yape" },
  { value: "PLIN", label: "Plin" },
  { value: "TARJETA", label: "Tarjeta" },
  { value: "TRANSFERENCIA", label: "Transferencia" }
] as const;
export const methodLabel = (value: string) => paymentMethods.find(m => m.value === value)?.label ?? value;

export const documentTypes: Record<string, string> = { BOLETA: "Boleta", FACTURA: "Factura", TICKET: "Ticket interno", NOTA_CREDITO: "Nota de crédito" };
export const documentTypeLabel = (value: string) => documentTypes[value] ?? value;

export const documentStatuses: Record<string, string> = {
  ISSUED: "Aceptado por SUNAT", PENDING: "Enviándose a SUNAT", UNKNOWN: "Por confirmar con SUNAT", REVIEW: "Revisar",
  FAILED: "Falló el envío: reintenta desde Documentos", REJECTED: "Rechazado por SUNAT", INTERNAL: "Interno, sin valor tributario"
};
/** Motivos de nota de crédito (catálogo 09 de SUNAT) que ofrece Caja: anulación o devolución por el total. */
export const creditNoteReasons = [
  { value: "01", label: "Anulación de la operación" },
  { value: "02", label: "Anulación por error en el RUC" },
  { value: "06", label: "Devolución total" }
] as const;

/** Estado legible de un documento; uno anulado con nota de crédito lo dice aunque SUNAT lo haya aceptado. */
export const documentStatusLabel = (status: string, annulled = false) => annulled ? "Anulado con nota de crédito" : documentStatuses[status] ?? status;
