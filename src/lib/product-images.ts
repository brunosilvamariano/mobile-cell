import sources from "../../docs/product-image-sources.json";
import type { Product } from "@/data/catalog";

// Replace only the previous managed catalog set. Merchant uploads stay intact.
const replacements = new Map(sources.map(source => [
  "https://sbtffotzkxggxbwvlrsr.supabase.co/storage/v1/object/public/product-images/auria-catalog-v1/" + source.slug + ".webp",
  source.local,
]));
export function withCurrentProductImages(product: Product): Product {
  return {...product, photos:product.photos.map(photo => replacements.get(photo) ?? photo)};
}
