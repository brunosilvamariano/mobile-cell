import fs from 'node:fs/promises';
import { productCutout } from './product-cutout.mjs';

// Run manually with: node scripts/prepare-product-images.mjs
// Source provenance and rights notes are recorded in the manifest.
const sources = JSON.parse(await fs.readFile('docs/product-image-sources.json', 'utf8'));
await fs.mkdir('public/products', { recursive: true });
for (const source of sources) {
  const response = await fetch(source.image);
  if (!response.ok) throw new Error(`${source.model}: HTTP ${response.status}`);
  const original = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(`public${source.local}`, await productCutout(original));
  console.log(source.model);
}
