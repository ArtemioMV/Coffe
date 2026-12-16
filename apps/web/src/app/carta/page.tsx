import { Menu } from "@/modules/catalogo/menu";
import { menu } from "@/modules/catalogo/service";
import { publicMetadata } from "@/lib/seo";

type Props = { searchParams: Promise<{ mesa?: string | string[] }> };
export async function generateMetadata({ searchParams }: Props) {
  return publicMetadata("/carta", (await searchParams).mesa !== undefined);
}

export default async function Page({ searchParams }: Props) {
  const { mesa } = await searchParams;
  const categories = await menu().catch(() => undefined);
  const tableToken = typeof mesa === "string" ? mesa : "";
  return <Menu key={tableToken} tableToken={tableToken} initialCategories={categories} />;
}
