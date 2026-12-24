import { readFileSync } from "node:fs";
const out=process.argv[2]; const J=(n)=>JSON.parse(readFileSync(`${out}/${n}.json`,"utf8")); const K=(v)=>String(v??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const runs=new Map(J("runs").map(r=>[r.published_batch_id,r.month_key])); const emp=new Map(J("employees").map(e=>[K(e.hr_id),e]));
const pay=new Map(); for(const s of J("salary")) pay.set(K(s.hr_id)+"|"+runs.get(s.batch_id),s);
const rows=J("audit"); const seen=new Set(); const mod=new Map();
for(const r of rows){ if(r.src!=="month"||r.st!=="Approved"||seen.has(r.id))continue; seen.add(r.id); const k=r.k+"|"+r.month; const o=mod.get(k)??{}; const col=r.cat==="unpaid_vacation"?"unpaid_vacations":r.cat==="fingerprint"?"finger_print":/^crm/.test(r.cat)?"crm":"other_deductions"; o[col]=(o[col]??0)+r.amt; mod.set(k,o);}
const isRep=(k)=>/medical rep/i.test(emp.get(k)?.job_title??""); const isFM=(k)=>/district|regional|national/i.test(emp.get(k)?.job_title??"");
let tot={};
for(const m of ["2026-07","2026-08","2026-09","2026-10","2026-11"]){ for(const col of ["crm","unpaid_vacations","finger_print","other_deductions"]){ let a=0,b=0,n=0,diff=[]; const keys=new Set([...pay.keys(),...mod.keys()].filter(k=>k.endsWith(m)&&(isRep(k.split("|")[0])||isFM(k.split("|")[0])))); for(const k of keys){const p=Number(pay.get(k)?.[col]??0),q=mod.get(k)?.[col]??0; a+=q;b+=p; if(p>0)n++; if(Math.abs(p-q)>1) diff.push(`${k.split("|")[0]} mod ${q.toFixed(0)} slip ${pay.has(k)?p.toFixed(0):"none"}${pay.get(k)?.comment&&col==="other_deductions"?" ("+String(pay.get(k).comment).slice(0,50)+")":""}`);} console.log(m,col,"module",a.toFixed(0),"payslip",b.toFixed(0),"people",n,"| diffs",diff.length, diff.slice(0,14).join("; ")); }}
