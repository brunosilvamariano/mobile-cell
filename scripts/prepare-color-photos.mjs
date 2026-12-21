import fs from 'node:fs/promises';
import { productCutout } from './product-cutout.mjs';

// Rebuild the per-color catalog assets without recoloring or generating products.
// Source/rights notes follow docs/catalog-photos.md and the source manifest.
const sources = JSON.parse(await fs.readFile('docs/product-color-image-sources.json', 'utf8'));
await fs.mkdir('public/products/colors', { recursive: true });
for (const source of sources) {
  const response = await fetch(source.source);
  if (!response.ok) throw new Error(`${source.model} ${source.color}: HTTP ${response.status}`);
  const original = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(`public${source.local}`, await productCutout(original, {matteFrame:source.source.includes('iphone-16-pro-finish-select')}));
  console.log(source.model, source.color);
}
