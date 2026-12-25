import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const require=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json');const sharp=require('sharp');
const s=JSON.parse(fs.readFileSync('seq.json','utf8'));
const want=process.argv.slice(3).map(Number);const tiles=[];
for(const n of want){const x=s.find(y=>y.n===n);let k=0;for(const p of x.paths){const f='img/'+path.basename(p);const b=await sharp(f).rotate().resize({width:900,height:1200,fit:'inside'}).toBuffer();const m=await sharp(b).metadata();
 const lab=Buffer.from(`<svg width="900" height="46"><rect width="900" height="46" fill="#fff"/><text x="8" y="34" font-size="32" fill="#c00">${n}${x.paths.length>1?'.'+(++k):''}</text></svg>`);
 tiles.push(await sharp({create:{width:900,height:1250,channels:3,background:'#ccc'}}).composite([{input:lab,left:0,top:0},{input:b,left:0,top:48}]).jpeg().toBuffer());}}
const cols=2,rows=Math.ceil(tiles.length/cols);
await sharp({create:{width:900*cols,height:1250*rows,channels:3,background:'#000'}}).composite(tiles.map((t,i)=>({input:t,left:(i%cols)*900,top:Math.floor(i/cols)*1250}))).jpeg({quality:88}).toFile(process.argv[2]);
console.log(tiles.length);
