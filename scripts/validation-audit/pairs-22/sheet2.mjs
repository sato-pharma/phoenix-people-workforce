import fs from 'fs'; import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');sharp.concurrency(2);
const S=process.argv[2],Q=JSON.parse(fs.readFileSync(S+'/weak2.json','utf8'));
const esc=s=>String(s??'').replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
const W=960,H=640;
async function cell(p){const f=S+'/img/'+(p.photo_path??'x').split('/').pop();let b;try{b=await sharp(f).rotate().toBuffer()}catch(e){b=await sharp({create:{width:300,height:500,channels:3,background:'#800'}}).jpeg().toBuffer()}
 const m=await sharp(b).metadata();const full=await sharp(b).resize(330,H-50,{fit:'inside'}).toBuffer();
 const boxes=(p.signboard_check?.signs??[]).filter(s=>s.kind!=='street').map(s=>s.box).filter(Boolean);
 let x0=0,y0=0,x1=1,y1=.85;if(boxes.length){x0=Math.min(...boxes.map(b=>b.left));y0=Math.min(...boxes.map(b=>b.top));x1=Math.max(...boxes.map(b=>b.left+b.width));y1=Math.max(...boxes.map(b=>b.top+b.height));}
 x0=Math.max(0,x0-.04);y0=Math.max(0,y0-.04);x1=Math.min(1,x1+.04);y1=Math.min(1,y1+.04);if(x1-x0<.1)x1=Math.min(1,x0+.1);if(y1-y0<.06)y1=Math.min(1,y0+.06);
 const crop=await sharp(b).extract({left:Math.floor(x0*m.width),top:Math.floor(y0*m.height),width:Math.max(10,Math.floor((x1-x0)*m.width)-1),height:Math.max(10,Math.floor((y1-y0)*m.height)-1)}).resize(W-340,H-50,{fit:'inside'}).normalise().sharpen().toBuffer();
 const t=Buffer.from(`<svg width="${W}" height="46"><rect width="100%" height="100%" fill="#fff"/><text x="6" y="33" font-size="28" font-family="Segoe UI,Tahoma,Arial" fill="#c00">${p.k}${p.s}</text><text x="${W-8}" y="33" font-size="27" text-anchor="end" font-family="Segoe UI,Tahoma,Arial">${esc(p.customer.name)} · ${esc(p.customer.speciality)}</text></svg>`);
 return sharp({create:{width:W,height:H,channels:3,background:'#ddd'}}).composite([{input:t,left:0,top:0},{input:full,left:0,top:48},{input:crop,left:338,top:48}]).jpeg({quality:86}).toBuffer();}
const ks=[...new Set(Q.map(q=>q.k))].filter(k=>k>5);
for(let i=0;i<ks.length;i+=3){const g=ks.slice(i,i+3);const parts=[];for(const [r,k] of g.entries()){const a=Q.filter(q=>q.k===k&&q.s==='a')[0],b=Q.filter(q=>q.k===k&&q.s==='b');for(const [c,p] of [a,b[b.length-1]].entries())parts.push({input:await cell(p),left:c*(W+8),top:r*(H+8)});}
 await sharp({create:{width:W*2+8,height:g.length*(H+8),channels:3,background:'#000'}}).composite(parts).jpeg({quality:85}).toFile(`${S}/sheets/p${String(g[0]).padStart(2,'0')}.jpg`);}
console.log(fs.readdirSync(S+'/sheets').join(' '));
