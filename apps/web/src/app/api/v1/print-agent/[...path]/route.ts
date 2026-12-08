import { z } from "zod";
import { body, failure, HttpError, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { authenticateAgent, claimJobs, reportJob } from "@/modules/impresion/service";

/**
 * Agente de impresión del local (`scripts/print-agent.mjs`). No es un navegador: se identifica con su clave
 * (`Authorization: Bearer …`, generada en Gestión → Impresoras) y no con la cookie de sesión, por eso vive fuera de la
 * ruta general y no exige cabecera Origin.
 * - POST jobs/claim: espera hasta ~20 s a que haya trabajos y devuelve hasta 5.
 * - POST jobs/:id/result: `{ ok, error? }` tras imprimir.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    const parts = (await context.params).path;
    await rateLimit(request, "print-agent", 120);
    await authenticateAgent(request);
    if (parts.join("/") === "jobs/claim") return json({ jobs: await claimJobs(request.signal) });
    if (parts[0] === "jobs" && parts[2] === "result" && parts.length === 3) return json(await reportJob(z.cuid().parse(parts[1]), await body(request)));
    throw new HttpError(404, "Ruta no encontrada");
  } catch (error) { return failure(error); }
}
