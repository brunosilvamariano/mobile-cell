import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Storefront from "@/components/storefront/Storefront";
import { getPublicCatalog } from "@/lib/supabase/catalog";
import { groupProducts } from "@/lib/product-models";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{slug: string}>; searchParams: Promise<{variante?: string; cor?: string}> };
const load = cache(async (slug: string) => {
  const products = await getPublicCatalog();
  return { products, group: groupProducts(products).find(group => group.slug === slug) };
});
export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {group} = await load((await params).slug);
  return {title: group ? `${group.name} ${group.category} | Áuria Mobile` : "Produto não encontrado | Áuria Mobile", description: group ? `Conheça o ${group.name}, compare as versões e escolha a cor desejada na Áuria Mobile.` : undefined};
}
export default async function ProductPage({params, searchParams}: Props) {
  const {slug} = await params;
  const {products, group} = await load(slug);
  if (!group) notFound();
  const query = await searchParams;
  const initialVariant = group.variants.some(p=>p.id===query.variante) ? query.variante : undefined;
  return <Storefront products={products} detailSlug={slug} initialVariant={initialVariant} initialColor={typeof query.cor === "string" ? query.cor : undefined} />;
}
