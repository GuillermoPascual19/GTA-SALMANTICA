import { readFileSync, mkdirSync, writeFileSync, statSync, rmSync } from 'node:fs';
import sharp from 'sharp';
import { facing, simplifyRing } from '../src/rings.ts';
import { rectify, relief } from './facade-image.mjs';

const root = 'assets-src/facades', out = 'public/city/facades';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const { buildings } = json('public/city/city.json');
const limit = 2048, pad = 8, ppm = 24;
const jobs = [], seen = new Set();
for (const { id, name, photos } of json(root+'/manifest.json')) {
  const b = buildings[id];
  if (!Number.isInteger(id) || !name || b?.n !== name) throw Error('Revisa edificio '+id);
  const ring = facing(simplifyRing(b.r, 0.25), false);
  for (const { file, edge, corners, source, license } of photos) {
    const key = id+'/'+edge;
    if (!Number.isInteger(edge) || edge<0 || edge*2>=ring.length || seen.has(key)
      || !/^\d+\.jpe?g$/i.test(file) || ![source,license].every(s=>typeof s==='string' && s.trim()))
      throw Error('Revisa tramo, archivo, fuente y licencia de '+key);
    seen.add(key);
    const i=edge*2, j=(i+2)%ring.length;
    const w=Math.round(ppm*Math.hypot(ring[i]-ring[j],ring[i+1]-ring[j+1]));
    const h=Math.round(ppm*(b.h-b.m));
    if (Math.min(w,h)<2 || Math.max(w,h)+2*pad>limit) throw Error('Dimensiones fuera de rango '+key);
    jobs.push({ file:root+'/'+id+'/'+file, corners, w,h,
      entry:{ id,name,ring,height:b.h-b.m,edge,source,license } });
  }
}

// Estantes por altura decreciente, con margen replicado para los mipmaps.
let x=0,y=0,row=0,width=0;
for (const job of jobs.sort((a,b)=>b.h-a.h)) {
  const w=job.w+2*pad, h=job.h+2*pad;
  if (x+w>limit) { y+=row; x=row=0; }
  if (y+h>limit) throw Error('Atlas lleno, reduce la selección');
  Object.assign(job,{x,y});
  x+=w;
  width=Math.max(width,x);
  row=Math.max(row,h);
}
const height=y+row;
const color=Buffer.alloc(width*height*3), normals=Buffer.alloc(color.length);
for (const {file,corners,w,h,x,y,entry} of jobs) {
  const {data,info} = await sharp(file).autoOrient().toColourspace('srgb').removeAlpha()
    .raw().toBuffer({resolveWithObject:true});
  const rgb=rectify({data,...info},corners,w,h);
  const {normal}=relief(rgb,w,h);
  for (let j=-pad;j<h+pad;j++) for (let i=-pad;i<w+pad;i++) {
    const src=3*(Math.min(h-1,Math.max(0,j))*w+Math.min(w-1,Math.max(0,i)));
    const dst=3*((y+pad+j)*width+x+pad+i);
    rgb.copy(color,dst,src,src+3);
    normal.copy(normals,dst,src,src+3);
  }
  entry.uv=[(x+pad+0.5)/width,1-(y+pad+h-0.5)/height,
    (x+pad+w-0.5)/width,1-(y+pad+0.5)/height];
}
mkdirSync(out,{recursive:true});
if (jobs.length) {
  const raw={width,height,channels:3};
  await sharp(color,{raw}).webp({quality:90}).toFile(out+'/color.webp');
  await sharp(normals,{raw}).webp({lossless:true}).toFile(out+'/normal.webp');
} else {
  for (const file of ['color.webp','normal.webp']) rmSync(out+'/'+file,{force:true});
}
writeFileSync(out+'/manifest.json',JSON.stringify(jobs.map(j=>j.entry)));
const files=jobs.length ? ['manifest.json','color.webp','normal.webp'] : ['manifest.json'];
console.log({width,height,bytes:files.reduce((s,f)=>s+statSync(out+'/'+f).size,0)});
