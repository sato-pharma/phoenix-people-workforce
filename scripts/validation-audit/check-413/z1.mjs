import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');
const s=JSON.parse(fs.readFileSync('seq.json','utf8')),Z=JSON.parse(fs.readFileSync('z.json','utf8'));
const W=590,H=900;
for(let g=0;g<Z.length;g+=6){const tiles=[];
 for(const n of Z.slice(g,g+6)){const f='img/'+path.basename(s[n-1].paths[0]);const i=await sharp(f).rotate().toBuffer();const m=await sharp(i).metadata();
  const st=await sharp(i).greyscale().stats();const dark=st.channels[0].mean<70;
  const r=await sharp(i).extract({left:0,top:0,width:m.width,height:Math.round(m.height*0.87)}).resize({width:W,height:H-44,fit:'inside'}).toColourspace('srgb').png().toBuffer();let q=sharp(r);
  q=dark?q.clahe({width:80,height:80,maxSlope:4}):q.normalise().sharpen();
  const b=await q.toBuffer();
  tiles.push(await sharp({create:{width:W,height:H,channels:3,background:'#ccc'}}).composite([{input:Buffer.from(`<svg width="${W}" height="42"><rect width="${W}" height="42" fill="#fff"/><text x="8" y="32" font-size="32" fill="#c00">${n} (${m.width}x${m.height})</text></svg>`),left:0,top:0},{input:b,left:0,top:44}]).jpeg().toBuffer());}
 await sharp({create:{width:W*3,height:H*2,channels:3,background:'#000'}}).composite(tiles.map((t,i)=>({input:t,left:(i%3)*W,top:Math.floor(i/3)*H}))).jpeg({quality:90}).toFile(`zoom/z${String(g/6+1).padStart(2,'0')}.jpg`);
}
console.log('done');
