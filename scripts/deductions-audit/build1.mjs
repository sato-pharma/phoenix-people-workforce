// Decides, per person-month-column, which approved rows the payslip really carries. Writes charged.json.
import { readFileSync, writeFileSync } from "node:fs";
const J=(n)=>JSON.parse(readFileSync(`out/${n}.json`,"utf8")); const K=(v)=>String(v??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const rm=new Map(J("runs").map(r=>[r.published_batch_id,r.month_key]));
const slip=new Map(); for(const s of J("salary")){const m=rm.get(s.batch_id); if(m)slip.set(K(s.hr_id)+"|"+m,s);}
const col=(c)=>c==="unpaid_vacation"||c==="insufficient_balance_vacation"?"unpaid_vacations":c==="fingerprint"?"finger_print":/^crm/.test(c)?"crm":"other_deductions";
const rows=J("audit").filter(r=>r.g!=="Other"); const cand=new Map();
for(const r of rows){ const c=cand.get(r.id)??{...r,dates:[],evs:[]}; c.dates.push(r.day); c.evs.push(r.ev); cand.set(r.id,c); }
const groups=new Map();
for(const c of cand.values()){ if(c.src!=="month"||!/^Approved/.test(c.st))continue; const key=[c.k,c.month,col(c.cat)].join("|"); (groups.get(key)??groups.set(key,[]).get(key)).push(c); }
const out=[]; const rec=[];
const overlap=(a,b)=>a.dates.some(d=>d&&b.dates.includes(d));
const keys=new Set(groups.keys()); for(const [kk,s] of slip){const [k,m]=kk.split("|"); if(!rows.some(r=>r.k===k)&&false)continue; for(const c of ["crm","unpaid_vacations","finger_print","other_deductions"]) if(Number(s[c]??0)>0)keys.add([k,m,c].join("|"));}
for(const key of keys){ const [k,m,c]=key.split("|"); const s=slip.get(k+"|"+m); const paid=s?Number(s[c]??0):null; const list=groups.get(key)??[]; const live=list.filter(x=>x.st==="Approved"); 
  // latest version of a replaced row per same day set
  const old=[...new Map(list.filter(x=>x.st!=="Approved").sort((a,b)=>String(a.created).localeCompare(String(b.created))).map(x=>[x.dates.join()+x.amt.toFixed(0),x])).values()];
  const pool=[...live,...old]; let pick=null; const liveSum=live.reduce((a,x)=>a+x.amt,0);
  if(paid!==null&&Math.abs(liveSum-paid)<=1.5)pick=live; else if(paid>0&&pool.length<=18){ let best=null; for(let b=1;b<1<<pool.length;b++){ let sum=0; for(let i=0;i<pool.length;i++)if(b>>i&1)sum+=pool[i].amt; if(Math.abs(sum-paid)>1.5)continue; const set=pool.filter((_,i)=>b>>i&1); if(set.some((x,i)=>set.slice(i+1).some(y=>overlap(x,y))))continue; const score=set.filter(x=>x.st!=="Approved").length+set.length/100; if(!best||score<best.score)best={score,set}; } pick=best?.set??null; }
  rec.push({k,m,c,paid,liveSum,matched:pick!==null,n:pick?.length??0,comment:s?.comment??null,published:!!s,live:live.map(x=>x.id),old:old.map(x=>[x.dates.join(),x.amt])});
  const chosen=new Set((pick??[]).map(x=>x.id));
  for(const x of pool){ if(chosen.has(x.id)) out.push({...x,charge:"On the payslip"}); else if(x.st==="Approved") out.push({...x,charge:!s?"No payslip that month":pick?"Not on the payslip":paid>0?"Payslip shows another amount":"Not on the payslip"}); }
}
// daily releases not already in a month row
for(const c of cand.values()) if(c.src==="daily"){ const also=out.find(x=>x.k===c.k&&x.dates.some(d=>c.dates.includes(d))); if(!also) out.push({...c,charge:"Shown to the employee daily, not deducted at month end"}); }
writeFileSync("out/charged.json",JSON.stringify(out)); writeFileSync("out/rec.json",JSON.stringify(rec));
const t={}; for(const x of out){const kk=[x.month,x.g,x.cat,x.charge].join(" | "); t[kk]=(t[kk]??0)+1;} for(const k of Object.keys(t).sort())console.log(k,t[k]);
const emp=new Map(J("employees").map(e=>[K(e.hr_id),e])); const fld=(k)=>/medical rep|district|regional|national/i.test(emp.get(k)?.job_title??"");
console.log("UNMATCHED"); for(const r of rec.filter(r=>!r.matched&&fld(r.k))) console.log(r.m,emp.get(r.k)?.nickname||emp.get(r.k)?.full_name,emp.get(r.k)?.job_title,emp.get(r.k)?.last_working_date,r.c,"slip",r.paid,"approved",r.liveSum.toFixed(0),JSON.stringify(r.old).slice(0,160),r.comment??"");
