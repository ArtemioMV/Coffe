import { DocumentPrint } from "@/modules/caja/document-print";
import { documentPrint } from "@/modules/caja/documents";
import { currentUser } from "@/modules/identidad/service";
import { HttpError } from "@/lib/http";

export const metadata = { title: "Comprobante electrónico", robots: { index: false, follow: false } };

// Se arma en el servidor (incluido el QR): llega listo para imprimir.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, currentUser()]);
  if (!user) return <DocumentPrint error="Tu sesión terminó. Vuelve a ingresar desde el panel." />;
  try {
    return <DocumentPrint data={await documentPrint(id, user)} />;
  } catch (e) {
    if (e instanceof HttpError) return <DocumentPrint error={e.message} />;
    throw e;
  }
}
