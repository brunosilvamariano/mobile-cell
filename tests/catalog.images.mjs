import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';

const colors = JSON.parse(await fs.readFile('docs/product-color-image-sources.json','utf8'));
const general = JSON.parse(await fs.readFile('docs/product-image-sources.json','utf8'));
for (const source of [...colors,...general]) {
  const {data,info} = await sharp('public'+source.local).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const label = source.model+' '+(source.color||'geral');
  assert.equal(info.width,1200,label);
  assert.equal(info.height,750,label);
  for (const p of [0,1199,1200*749,1200*750-1]) assert.equal(data[p*4+3],0,label+' has no rectangular backdrop');
  let top=750,bottom=0;
  for(let p=0;p<1200*750;p++) if(data[p*4+3]>128){top=Math.min(top,Math.floor(p/1200));bottom=Math.max(bottom,Math.floor(p/1200));}
  if(source.color) assert.ok(bottom-top>=680,label+' fills the frame with a complete product');
}
assert.ok(colors.filter(s=>/^iPhone (16$|18)/.test(s.model)).every(s=>!s.source.includes('_AV2')),'camera close-ups must not be used as catalog photos');
console.log(`Verified ${colors.length} color images and ${general.length} general images: consistent dimensions, transparent backdrop and product framing.`);
