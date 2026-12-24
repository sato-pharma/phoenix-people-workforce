import fs from "node:fs"; import {held,verdict,nm,K,emp} from "./verdict.mjs";
const J=(d,n)=>JSON.parse(fs.readFileSync(`${d}/live-2026-12-${n}.json`,"utf8")); const ev=new Map(JSON.parse(fs.readFileSync("out/ev.json","utf8")));
const g=(k)=>{const t=emp.get(k)?.job_title??"";return /medical rep/i.test(t)?"Rep":/(district|regional|national)/i.test(t)?"Field manager":"Other"};
export const dec=[]; const push=(hr,cat,sys,date,days,amt,reason)=>{const k=K(hr);if(g(k)==="Other"||date>"2026-12-23")return;const e=ev.get(`${k}|${date}`)??{};const x={k,name:nm(k),g:g(k),cat,sys,month:"2026-12",days,amt,reason,line:emp.get(k)?.line_id};const [v,why]=verdict(x,date,e);dec.push({...x,day:date,held:held(e),v,why});};
for(const l of J("out","crm").lines)for(const d of l.days??[])push(l.employeeHrId,"crm","crm_visits_mirror",d.date,d.daysCount,d.amount,l.reason);
for(const l of J("after","unpaid_vacation").lines)for(const d of l.days??[])push(l.employeeHrId,"unpaid_vacation","vacation_balance",d.date,d.daysCount,d.amount,l.reason);
for(const l of J("after","no_records_activity").lines)for(const d of l.days??[])push(l.employeeHrId,"no_records","no_activity_engine",d.date,d.daysCount,d.amount,l.reason);
for(const x of J("out","half").drafts)push(x.employeeHrId,"crm_half_day","crm_half_day",x.sourceRecordId.slice(-10),0.5,x.estimatedAmount,x.reason);
for(const x of J("after","dsm")){const all=x.dates??x.evidence?.dates;const past=all.filter(d=>d<="2026-12-23");for(const d of past){const thu=new Date(d+"T00:00Z").getUTCDay()===4;const w=all.reduce((a,z)=>a+(new Date(z+"T00:00Z").getUTCDay()===4?0.5:1),0);push(x.employeeHrId,"crm","dsm_no_record",d,thu?0.5:1,Math.round(x.estimatedAmount/w*(thu?0.5:1)*100)/100,x.reason);}}
if(process.argv[1].endsWith("dec.mjs"))for(const x of dec)if(x.v!=="Stands"||x.held.length||x.sys==="dsm_no_record")console.log([x.name,x.day,x.cat+"/"+x.sys,x.days,x.amt,x.v,x.why,x.held.join("; ")].join(" | "));
