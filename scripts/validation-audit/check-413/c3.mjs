import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');
const s=JSON.parse(fs.readFileSync('seq.json','utf8'));
const all=[[17,200,140,365,275,-8],[17,410,105,553,235,-8],[84,335,305,430,355],[84,340,160,415,225],[84,345,235,400,285],[84,280,120,330,175],[114,0,130,55,250],[114,170,320,290,420],[114,295,370,440,465],[114,325,300,445,425],[115,115,165,335,305],[123,212,112,347,238],[147,188,172,272,292],[193,90,280,330,490,-90],[193,85,0,215,115,-90],[193,435,330,553,425,-90],
[253,215,160,310,330],[255,210,330,470,620,45],[255,350,625,525,760,12],[262,262,345,306,395],[268,275,320,332,364],[268,322,300,395,345],[269,165,250,265,335],[269,135,175,250,265],[269,250,180,350,270],[271,105,165,395,300],[325,205,60,395,640,-90],[377,212,226,286,290],[383,105,215,255,325],[383,470,420,553,500],[383,265,515,400,605],[383,110,400,235,450]];
const mk=async([n,a,b,c,d,rot])=>{const f='img/'+path.basename(s[n-1].paths[0]);const i=await sharp(f).rotate().toBuffer();const m=await sharp(i).metadata();
  const sc=Math.max(m.width/590,Math.round(m.height*0.87)/856);
  const L=Math.max(0,Math.round(a*sc)),T=Math.max(0,Math.round(b*sc)),R=Math.min(m.width,Math.round(c*sc)),B=Math.min(m.height,Math.round(d*sc));
  let e=await sharp(i).extract({left:L,top:T,width:R-L,height:B-T}).toColourspace('srgb').png().toBuffer();
  if(rot)e=await sharp(e).rotate(rot,{background:'#888'}).png().toBuffer();
  e=await sharp(e).resize({width:880,height:520,fit:'inside',kernel:'cubic'}).png().toBuffer();
  const t=await sharp(e).normalise({lower:2,upper:98}).clahe({width:220,height:220,maxSlope:2}).blur(0.8).png().toBuffer();
  return sharp({create:{width:886,height:526,channels:3,background:'#fff'}}).composite([{input:t,left:0,top:0},{input:Buffer.from(`<svg width="80" height="40"><rect width="80" height="40" fill="#ff0"/><text x="6" y="30" font-size="30">${n}</text></svg>`),left:804,top:484}]).jpeg().toBuffer();};
for(let g=0,k=0;g<all.length;g+=8){const tiles=await Promise.all(all.slice(g,g+8).map(mk));
 await sharp({create:{width:886*2,height:526*Math.ceil(tiles.length/2),channels:3,background:'#000'}}).composite(tiles.map((t,i)=>({input:t,left:(i%2)*886,top:Math.floor(i/2)*526}))).jpeg({quality:90}).toFile(`crop/d${++k}.jpg`);}
console.log(all.length);
