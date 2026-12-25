import fs from 'fs';const D=JSON.parse(fs.readFileSync('data.json'));const S=JSON.parse(fs.readFileSync('seq.json'));
const hav=(a,b,c,d)=>{const r=Math.PI/180,x=Math.sin((c-a)*r/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin((d-b)*r/2)**2;return Math.round(12742000*Math.asin(Math.sqrt(x)))};
const ca=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'Africa/Cairo',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'-';
const N=Object.fromEntries(S.map(x=>[x.id,x]));const by=Object.fromEntries(D.customers.map(c=>[c.id,c]));
const act=D.places.filter(p=>p.status==='active'&&N[p.customer_id]).sort((a,b)=>N[a.customer_id].n-N[b.customer_id].n);
console.log('--new visits farther than 60 m');
for(const x of S){const ps=act.filter(p=>p.customer_id===x.id);const V=D.visits.filter(v=>v.customer_id===x.id&&!v.imported_from_ireports360_at&&!v.archived_at&&v.lat!=null).sort((a,b)=>a.captured_at<b.captured_at?-1:1);
 const L=V.map(v=>({t:ca(v.captured_at),m:Math.min(...ps.map(p=>hav(v.lat,v.lon,p.lat,p.lon))),acc:Math.round(v.accuracy_meters??-1),f:v.location_flag}));if(L.some(l=>l.m>60))console.log(x.n,x.name,L.map(l=>`${l.t} ${l.m}m±${l.acc} ${l.f}`).join(' ; '));}
console.log('--old CRM visits/check-ins vs place: median >150');
const norm=s=>s?.replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,'');
for(const x of S){const c=by[x.id];const ps=act.filter(p=>p.customer_id===x.id);const ck=D.checkins.filter(k=>k.contact_crm_id===(c.reference_contact_crm_id??-1)&&k.lat!=null).map(k=>Math.min(...ps.map(p=>hav(k.lat,k.lon,p.lat,p.lon)))).sort((a,b)=>a-b);
 if(ck.length&&ck[Math.floor(ck.length/2)]>150)console.log(x.n,x.name,'n',ck.length,'min',ck[0],'med',ck[Math.floor(ck.length/2)],'max',ck.at(-1),'within100',ck.filter(z=>z<=100).length);}
console.log('--same name other lines');
const toks=s=>(s||'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/عبد ال/g,'عبدال').split(/\s+/).filter(Boolean);
for(const x of S){const t=toks(x.name);const ps=act.filter(p=>p.customer_id===x.id);
 const m=D.others.filter(o=>{const u=toks(o.name);const c=t.filter(z=>u.includes(z)).length;return c>=2&&(c>=Math.min(t.length,u.length))});
 const r=m.map(o=>{const op=D.oplaces.filter(p=>p.customer_id===o.id);if(!op.length)return null;const d=Math.min(...op.flatMap(q=>ps.map(p=>hav(q.lat,q.lon,p.lat,p.lon))));return `${o.name}(${o.seat_id},${o.speciality},${o.validated_at?'val':'no'}) ${d}m`}).filter(Boolean);if(r.length)console.log(x.n,x.name,'=>',r.join(' ; '));}
console.log('--pairs of her places within 15 m sharing');
console.log('--consecutive captures gaps/speed');
const cap=act.map(p=>({n:N[p.customer_id].n,name:N[p.customer_id].name,t:+new Date(p.captured_at),lat:p.lat,lon:p.lon})).sort((a,b)=>a.t-b.t);
for(let i=1;i<cap.length;i++){const a=cap[i-1],b=cap[i],dt=(b.t-a.t)/60000,m=hav(a.lat,a.lon,b.lat,b.lon);if(dt<600&&m/1000/(dt/60)>60&&m>300)console.log(a.n,a.name,'->',b.n,b.name,Math.round(dt*10)/10+'min',m+'m',Math.round(m/1000/(dt/60))+'km/h');}
