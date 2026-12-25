import fs from 'fs'; import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');sharp.concurrency(2);
const S=process.argv[2],Q=JSON.parse(fs.readFileSync(S+'/weak.json','utf8'));
const esc=s=>String(s??'').replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
const W=880,H=560;
async function cell(p,n){const f=S+'/img/'+p.photo_path.split('/').pop();let b;try{b=await sharp(f).rotate().toBuffer()}catch(e){b=await sharp({create:{width:300,height:500,channels:3,background:'#800'}}).jpeg().toBuffer()}
 const m=await sharp(b).metadata();const full=await sharp(b).resize(290,H-50,{fit:'inside'}).toBuffer();
 const boxes=(p.signboard_check?.signs??[]).filter(s=>s.kind!=='street').map(s=>s.box).filter(Boolean);
 let x0=0,y0=0,x1=1,y1=.85;if(boxes.length){x0=Math.min(...boxes.map(b=>b.left));y0=Math.min(...boxes.map(b=>b.top));x1=Math.max(...boxes.map(b=>b.left+b.width));y1=Math.max(...boxes.map(b=>b.top+b.height));}
 x0=Math.max(0,x0-.04);y0=Math.max(0,y0-.04);x1=Math.min(1,x1+.04);y1=Math.min(1,y1+.04);if(x1-x0<.1)x1=Math.min(1,x0+.1);if(y1-y0<.06)y1=Math.min(1,y0+.06);
 const crop=await sharp(b).extract({left:Math.floor(x0*m.width),top:Math.floor(y0*m.height),width:Math.max(10,Math.floor((x1-x0)*m.width)-1),height:Math.max(10,Math.floor((y1-y0)*m.height)-1)}).resize(W-300,H-50,{fit:'inside'}).normalise().sharpen().toBuffer();
 const t=Buffer.from(`<svg width="${W}" height="46"><rect width="100%" height="100%" fill="#fff"/><text x="6" y="33" font-size="28" font-family="Segoe UI,Tahoma,Arial" fill="#c00">${n}</text><text x="${W-8}" y="33" font-size="27" text-anchor="end" font-family="Segoe UI,Tahoma,Arial">${esc(p.customer.name)} · ${esc(p.customer.speciality)}</text></svg>`);
 return sharp({create:{width:W,height:H,channels:3,background:'#ddd'}}).composite([{input:t,left:0,top:0},{input:full,left:0,top:48},{input:crop,left:298,top:48}]).jpeg({quality:85}).toBuffer();}
const per=6,N=Math.ceil(Q.length/per);const [a,z]=(process.argv[3]||`0-${N}`).split('-').map(Number);
for(let s=a;s<Math.min(z,N);s++){const part=await Promise.all(Q.slice(s*per,s*per+per).map((p,i)=>cell(p,s*per+i+1)));await sharp({create:{width:W*2+8,height:H*3+16,channels:3,background:'#000'}}).composite(part.map((input,i)=>({input,left:(i%2)*(W+8),top:Math.floor(i/2)*(H+8)}))).jpeg({quality:84}).toFile(`${S}/sheets/s${String(s+1).padStart(2,'0')}.jpg`);}
console.log('sheets',a,z);
