import { z } from "zod";
export const settingsInput = z.object({
  businessName: z.string().trim().max(160).default(""), ruc: z.string().regex(/^(\d{11})?$/).default(""), address: z.string().trim().max(300).default(""),
  // WhatsApp público del local (botón flotante). Vacío = se usa BUSINESS_WHATSAPP o no se muestra el botón.
  whatsapp: z.string().trim().regex(/^(\+?[\d\s()-]{8,22})?$/, "Escribe el número con código de país, por ejemplo +51 987 654 321").default(""),
  validationSeconds: z.number().int().min(30).max(3600).default(120), escalationSeconds: z.number().int().min(60).max(7200).default(300),
  pickupSeconds: z.number().int().min(15).max(3600).default(60), pickupEscalationSeconds: z.number().int().min(30).max(7200).default(120),
  autoReleaseMinutes: z.number().int().min(0).max(240).default(0), allowNegativeStock: z.boolean().default(false), autoValidateTrusted: z.boolean().default(false),
  taxRate: z.string().regex(/^0(\.\d{1,4})?$/).default("0.18"), servicePercent: z.number().int().min(0).max(30).default(0),
  pointsPerSol: z.number().int().min(0).max(100).default(1), redemptionPoints: z.number().int().min(1).max(100000).default(100), redemptionCents: z.number().int().min(1).max(100000).default(500),
  // Feriados oficiales (AAAA-MM-DD separados por coma o espacio) que no cuentan como días hábiles en el plazo del Libro de Reclamaciones.
  claimHolidays: z.string().trim().max(3000).regex(/^(\d{4}-\d{2}-\d{2}(?:[\s,;]+|$))*$/, "Escribe las fechas como AAAA-MM-DD separadas por coma, por ejemplo 2026-01-01, 2026-04-02").default("")
}).refine(v => v.escalationSeconds >= v.validationSeconds && v.pickupEscalationSeconds >= v.pickupSeconds, "El escalamiento debe ser posterior al primer aviso");
export type RestaurantSettings = z.infer<typeof settingsInput>;
