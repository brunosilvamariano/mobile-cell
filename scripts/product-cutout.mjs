import sharp from 'sharp';

// Remove only the uniform backdrop connected to the outside of the photograph.
// Enclosed whites (screens, logos, cases) keep their original pixels and colors.
export async function productCutout(original, {matteFrame = false} = {}) {
  if (matteFrame) {
    const frame = await sharp(original).trim({threshold:8}).png().toBuffer();
    const {width,height} = await sharp(frame).metadata();
    original = await sharp(frame).extract({left:3,top:3,width:width-6,height:height-6}).png().toBuffer();
  }
  const {data, info} = await sharp(original).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const {width, height} = info;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const reference = [data[0], data[1], data[2]];
  const transparent = data[3] < 16;
  let head = 0, tail = 0;
  function visit(pixel) {
    if (visited[pixel]) return;
    visited[pixel] = 1;
    const offset = pixel * 4;
    const matches = data[offset + 3] < 16 || (!transparent && reference.every((v,c) => Math.abs(data[offset+c]-v) <= 20));
    if (matches) { data[offset+3] = 0; queue[tail++] = pixel; }
  }
  for (let x=0;x<width;x++) {visit(x);visit((height-1)*width+x);}
  for (let y=0;y<height;y++) {visit(y*width);visit(y*width+width-1);}
  while(head<tail) {
    const p=queue[head++],x=p%width,y=Math.floor(p/width);
    if(x)visit(p-1);if(x<width-1)visit(p+1);if(y)visit(p-width);if(y<height-1)visit(p+width);
  }
  const cutout = await sharp(data,{raw:{width,height,channels:4}}).trim({threshold:8}).png().toBuffer();
  const product = await sharp(cutout).resize(1100,690,{fit:'inside'}).png().toBuffer();
  const size = await sharp(product).metadata();
  return sharp({create:{width:1200,height:750,channels:4,background:'#0000'}})
    .composite([{input:product,left:Math.round((1200-size.width)/2),top:Math.round((750-size.height)/2)}])
    .webp({quality:94,alphaQuality:100}).toBuffer();
}
