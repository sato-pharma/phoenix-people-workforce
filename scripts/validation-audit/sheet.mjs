import fs from 'fs'; import {createRequire} from 'module';
const sharp=createRequire('F:/Phoenix Workforce/phoenix-workforce/package.json')('sharp');
const S=process.argv[2],D=JSON.parse(fs.readFileSync(S+'/data.json','utf8')),Q=JSON.parse(fs.readFileSync(S+'/seq.json','utf8'));
const cells=[];for(const q of Q){const c=D.customers.find(x=>x.id===q.id);const ps=D.places.filter(p=>p.customer_id===c.id&&p.status==='active').sort((a,b)=>a.captured_at<b.captured_at?-1:1);ps.forEach((p,k)=>cells.push({n:q.n+(ps.length>1?'ab'[k]:''),c,p}))}
const esc=s=>String(s??'').replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
const W=880,H=560;
async function cell({n,c,p}){const f=S+'/img/'+p.photo_path.split('/').pop();const b=await sharp(f).rotate().toBuffer();const m=await sharp(b).metadata();
 const full=await sharp(b).resize(300,H-50,{fit:'inside'}).toBuffer();
 const boxes=(p.signboard_check?.signs??[]).map(s=>s.box).filter(Boolean);let crop;
 let x0=0,y0=0,x1=1,y1=.8;if(boxes.length){x0=Math.min(...boxes.map(b=>b.left));y0=Math.min(...boxes.map(b=>b.top));x1=Math.max(...boxes.map(b=>b.left+b.width));y1=Math.max(...boxes.map(b=>b.top+b.height));}
 x0=Math.max(0,x0-.03);y0=Math.max(0,y0-.03);x1=Math.min(1,x1+.03);y1=Math.min(1,y1+.03);
 crop=await sharp(b).extract({left:Math.floor(x0*m.width),top:Math.floor(y0*m.height),width:Math.max(10,Math.floor((x1-x0)*m.width)-1),height:Math.max(10,Math.floor((y1-y0)*m.height)-1)}).resize(W-310,H-50,{fit:'inside'}).toBuffer();
 const t=Buffer.from(`<svg width="${W}" height="46"><rect width="100%" height="100%" fill="#fff"/><text x="6" y="33" font-size="28" font-family="Segoe UI,Tahoma,Arial" fill="#c00">${n}</text><text x="${W-8}" y="33" font-size="27" text-anchor="end" font-family="Segoe UI,Tahoma,Arial">${esc(c.name)} · ${esc(c.speciality||c.customer_type)}</text></svg>`);
 return sharp({create:{width:W,height:H,channels:3,background:'#ddd'}}).composite([{input:t,left:0,top:0},{input:full,left:0,top:48},{input:crop,left:308,top:48}]).jpeg({quality:85}).toBuffer();}
const per=6;const N=Math.ceil(cells.length/per);fs.mkdirSync(S+'/sheets',{recursive:true});
for(let s=0;s<N;s++){const part=await Promise.all(cells.slice(s*per,s*per+per).map(cell));await sharp({create:{width:W*2+8,height:H*3+16,channels:3,background:'#000'}}).composite(part.map((input,i)=>({input,left:(i%2)*(W+8),top:Math.floor(i/2)*(H+8)}))).jpeg({quality:84}).toFile(`${S}/sheets/s${String(s+1).padStart(2,'0')}.jpg`);}
console.log(cells.length,'cells',N,'sheets');
