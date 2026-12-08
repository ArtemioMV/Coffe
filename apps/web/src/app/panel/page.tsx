import { Panel } from "@/modules/administracion/panel";
import { currentUser } from "@/modules/identidad/service";
import { withAreas } from "@/modules/identidad/permissions";

// La sesión se lee en el servidor: el panel abre con el usuario y sus secciones ya resueltos, sin una consulta extra al cargar.
export default async function Page({ searchParams }: { searchParams: Promise<{ vista?: string; mesa?: string; cuenta?: string }> }) {
  const [user, { vista, mesa, cuenta }] = await Promise.all([currentUser(), searchParams]);
  return <Panel initialUser={await withAreas(user)} initialTab={vista} initialTableId={mesa} initialAccount={cuenta} />;
}
