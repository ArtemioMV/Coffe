/**
 * Reglas del receptor de comprobantes (SUNAT). Las usan la pantalla de caja (aviso antes de enviar)
 * y el servidor (rechazo con 422), para que el error se vea antes de gastar un correlativo.
 */

/** Desde este importe la boleta debe identificar al adquiriente (DNI o CE). */
export const BOLETA_ID_THRESHOLD_CENTS = 70000;

const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** RUC de 11 dígitos con prefijo válido (10, 15, 16, 17, 20) y dígito verificador módulo 11. */
export function validRuc(ruc: string) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false;
  const sum = RUC_WEIGHTS.reduce((total, weight, index) => total + weight * Number(ruc[index]), 0);
  const check = (11 - (sum % 11)) % 10;
  return check === Number(ruc[10]);
}

export const validDni = (value: string) => /^\d{8}$/.test(value);
/** Carné de extranjería u otro documento: 9 a 12 caracteres alfanuméricos. */
const validForeignId = (value: string) => /^[A-Za-z0-9]{9,12}$/.test(value);

/** Devuelve el problema del receptor en español, o `null` si se puede emitir. `totalCents`: importe del comprobante. */
export function customerProblem(type: "TICKET" | "BOLETA" | "FACTURA", document: string, name: string, totalCents: number): string | null {
  const doc = document.trim(), person = name.trim();
  if (type === "FACTURA") {
    if (!validRuc(doc)) return "La factura necesita un RUC válido de 11 dígitos.";
    if (person.length < 2) return "Indica la razón social del cliente.";
    return null;
  }
  if (type === "BOLETA") {
    if (doc && !validDni(doc) && !validForeignId(doc)) return "El DNI debe tener 8 dígitos (o un carné de extranjería de 9 a 12 caracteres).";
    if (totalCents >= BOLETA_ID_THRESHOLD_CENTS) {
      if (!doc) return "Desde S/ 700 la boleta debe llevar el DNI del cliente.";
      if (person.length < 2) return "Desde S/ 700 la boleta debe llevar el nombre del cliente.";
    }
  }
  return null;
}
