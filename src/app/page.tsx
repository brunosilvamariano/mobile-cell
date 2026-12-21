import Storefront from "@/components/storefront/Storefront";
import { getPublicCatalog } from "@/lib/supabase/catalog";
export const dynamic = "force-dynamic";
export default async function HomePage({ searchParams }: { searchParams: Promise<{ busca?: string; categoria?: string }> }) {
  const query = await searchParams;
  const category = ["Lacrado", "Seminovo", "Apple Watch"].includes(query.categoria || "") ? query.categoria : "Todos";
  return <Storefront products={await getPublicCatalog()} initialQuery={typeof query.busca === "string" ? query.busca : ""} initialCategory={category} />;
}
