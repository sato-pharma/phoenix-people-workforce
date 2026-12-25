import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');
const w=JSON.parse(fs.readFileSync('weak.json','utf8'));
const Z=[1,5,6,16,34,56,63,66,70,71,79,91,93,129,162,163,164,170,209,213,237,280,284,285,286,288,289,290,292,294,295,297,313,318,327,346,354,356,360,364,366,368,371,374,375,378,389,406];
const D=[...Z,17,21,43,84,86,113,114,115,193,240,253,255,269,287,304,333,345,363,383].sort((a,b)=>a-b);
fs.writeFileSync('doubt.json',JSON.stringify(D));
const W=590,H=900;const jobs=[];
for(let g=0;g<Z.length;g+=6)jobs.push((async()=>{
 const tiles=await Promise.all(Z.slice(g,g+6).map(async n=>{const f='img/'+path.basename(w[n-1].photo_path);const i=await sharp(f).rotate().toBuffer();const m=await sharp(i).metadata();
  const b=await sharp(i).extract({left:0,top:0,width:m.width,height:Math.round(m.height*0.88)}).resize({width:W,height:H-44,fit:'inside'}).normalise().sharpen().toBuffer();
  return sharp({create:{width:W,height:H,channels:3,background:'#ccc'}}).composite([{input:Buffer.from(`<svg width="${W}" height="42"><rect width="${W}" height="42" fill="#fff"/><text x="8" y="32" font-size="28" fill="#c00">${n} ${w[n-1].customer.name}</text></svg>`),left:0,top:0},{input:b,left:0,top:44}]).jpeg().toBuffer();}));
 await sharp({create:{width:W*3,height:H*2,channels:3,background:'#000'}}).composite(tiles.map((t,i)=>({input:t,left:(i%3)*W,top:Math.floor(i/3)*H}))).jpeg({quality:88}).toFile(`fin/f${g/6+1}.jpg`);})());
await Promise.all(jobs);
console.log(D.length,'customers:',D.map(n=>`'${w[n-1].customer_id}'`).join(','));
