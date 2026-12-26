// The sales as the distributors' files gave them: every validated import row of the ten products, July to November 2026. Read only.
import { readFileSync, writeFileSync } from "node:fs";
const env={};for(const l of readFileSync("F:/Phoenix Workforce/phoenix-workforce/.env.local","utf8").split(/\r?\n/)){const m=l.match(/^([A-Z0-9_]+)=(.*)$/);if(m)env[m[1]]=m[2].replace(/^["']|["']$/g,"");}
const B=env.NEXT_PUBLIC_SUPABASE_URL,K=env.SUPABASE_SERVICE_ROLE_KEY;if(!B.includes("ozucdzovmcqvepbozvqf"))throw new Error("not production");
const get=async(p,from,size=1000)=>{for(let i=0;;i++){try{const r=await fetch(`${B}/rest/v1/${p}`,{headers:{apikey:K,Authorization:`Bearer ${K}`,Range:`${from}-${from+size-1}`},signal:AbortSignal.timeout(40000)});if(r.ok)return r.json();throw new Error(r.status+" "+(await r.text()).slice(0,200));}catch(e){if(i>=4)throw e;await new Promise(z=>setTimeout(z,1500*(i+1)));}}};
const all=async(p)=>{const o=[];for(let f=0;;f+=1000){const r=await get(p,f);o.push(...r);if(r.length<1000)return o;}};
const batches=await all("source_of_sales_import_batches?select=*&status=eq.validated&order=id");console.log("batches",batches.length,Object.keys(batches[0]).join(","));
const products=await all("source_of_sales_products?select=product_code,product_name,family,line&order=product_code");
const F=new Set(["Royafloxacin","Saginko","Tebofortin","Conviban","Rispadex","Dolabactin","Dopaminict","Lacto Advanced","Ivyronc","Guamusin"]);
const codes=products.filter(p=>F.has(p.family)&&!["LA003","LA004","SS001"].includes(p.product_code));console.log(codes.map(c=>c.product_code+" "+c.family).join(" | "));
const jobs=[];const rows=[];
for(const c of codes)for(const m of ["2026-07","2026-08","2026-09","2026-10","2026-11"])jobs.push([c,m]);
let at=0;const work=async()=>{while(at<jobs.length){const [c,m]=jobs[at++];const r=await all(`source_of_sales_import_rows?select=id,batch_id,distributor_code,invoice_period,product_code,official_line,qty,client_code,area_code,brick_id,is_direct,validation_state&product_code=eq.${encodeURIComponent(c.product_code)}&invoice_period=eq.${m}&order=id`);for(const x of r)rows.push({...x,family:c.family});}};
const t=Date.now();await Promise.all(Array.from({length:8},work));
writeFileSync(process.argv[2],JSON.stringify({products,batches:batches.map(b=>b.id),rows}));console.log("rows",rows.length,((Date.now()-t)/1000).toFixed(0)+"s");
const ok=new Set(batches.map(b=>b.id));const by={};for(const r of rows){const k=ok.has(r.batch_id)?"validated":"other";by[k+"|"+r.validation_state]=(by[k+"|"+r.validation_state]||0)+1;}console.log(by);
