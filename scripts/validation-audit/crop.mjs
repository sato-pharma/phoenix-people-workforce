import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');
const s=JSON.parse(fs.readFileSync('seq.json','utf8'));
// n: [x0,y0,x1,y1] in 675x1200 display coords
const C=JSON.parse(process.argv[3]);const tiles=[];
for(const [n,b] of C){const x=s.find(y=>y.n===n);const f='img/'+path.basename(x.paths[0]);const i=await sharp(f).rotate().toBuffer();const m=await sharp(i).metadata();const k=m.width/675;
 const t=await sharp(i).extract({left:Math.round(b[0]*k),top:Math.round(b[1]*k),width:Math.round((b[2]-b[0])*k),height:Math.round((b[3]-b[1])*k)}).resize({width:880,height:560,fit:'inside'}).normalise().sharpen().toBuffer();
 console.log(n,m.width,m.height);tiles.push(await sharp({create:{width:890,height:570,channels:3,background:'#fff'}}).composite([{input:t,left:0,top:0},{input:Buffer.from(`<svg width="80" height="40"><rect width="80" height="40" fill="#ff0"/><text x="6" y="30" font-size="30">${n}</text></svg>`),left:800,top:0}]).jpeg().toBuffer());}
const R=Math.ceil(tiles.length/2);await sharp({create:{width:1780,height:570*R,channels:3,background:'#000'}}).composite(tiles.map((t,i)=>({input:t,left:(i%2)*890,top:Math.floor(i/2)*570}))).jpeg({quality:90}).toFile(process.argv[2]);
