export function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32 || value.startsWith("generar-")) throw new Error("Configura AUTH_SECRET con npm run env:setup");
  return value;
}
export function origin() {
  return new URL(process.env.APP_ORIGIN || "http://localhost:3000").origin;
}
/**
 * Número de WhatsApp del local en formato internacional sin «+» (p. ej. 51987654321), o "" si no está configurado.
 * Acepta espacios, guiones y «+»; un celular peruano de 9 dígitos se completa con el código 51.
 */
export function whatsappNumber(value = process.env.BUSINESS_WHATSAPP || "") {
  const digits = value.replace(/[\s+()-]/g, "");
  if (/^9\d{8}$/.test(digits)) return `51${digits}`;
  return /^\d{8,15}$/.test(digits) ? digits : "";
}
export function business() {
  return { name: process.env.BUSINESS_NAME || "", ruc: process.env.BUSINESS_RUC || "", address: process.env.BUSINESS_ADDRESS || "" };
}
