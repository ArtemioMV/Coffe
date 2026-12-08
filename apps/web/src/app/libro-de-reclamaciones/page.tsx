import { connection } from "next/server";
import { ClaimForm } from "@/modules/reclamaciones/forms";
import { publicMetadata } from "@/lib/seo";
import { configuredBusiness } from "@/modules/configuracion/service";
export const generateMetadata = () => publicMetadata("/libro-de-reclamaciones");

/** Los datos del establecimiento llegan con la página: si se pedían desde el navegador, empujaban el formulario. */
export default async function Page() {
  await connection();
  const business = await configuredBusiness().catch(() => null);
  return <ClaimForm initialProvider={business && { name: business.name, ruc: business.ruc, address: business.address }} />;
}
