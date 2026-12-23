import Storefront from "@/components/storefront/Storefront";
import { getPublicCatalog } from "@/lib/supabase/catalog";
import { getRequestStore } from "@/lib/store/server";
export const dynamic = "force-dynamic";
export default async function HomePage({ searchParams }: { searchParams: Promise<{ busca?: string; categoria?: string }> }) {
  const query = await searchParams;
  const store = await getRequestStore();
  const category = ["Lacrado", "Seminovo", "Apple Watch"].includes(query.categoria || "") ? query.categoria : "Todos";
  return <Storefront key={store.id} products={await getPublicCatalog(store)} initialQuery={typeof query.busca === "string" ? query.busca : ""} initialCategory={category} />;
}
