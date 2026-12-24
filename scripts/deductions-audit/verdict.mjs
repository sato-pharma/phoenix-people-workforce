// One verdict per charged day. Exports rows; run directly to list the ones that do not simply stand.
import fs from "node:fs";
const J=(n)=>JSON.parse(fs.readFileSync(new URL(`./out/${n}.json`,import.meta.url),"utf8")); const K=(v)=>String(v??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const emp=new Map(J("employees").map(e=>[K(e.hr_id),e])); export const nm=(k)=>{const e=emp.get(K(k)); return e?e.nickname||e.full_name:String(k??"");};
const pl=(n,w)=>`${n} ${w}${n===1?"":"s"}`;
const mins=(t)=>{const [h,m]=String(t).split(":").map(Number); return h*60+m;};
const phoenixHalf=(vs,half)=>vs.filter(v=>half==="am"?mins(v.t)>=120&&mins(v.t)<13*60:mins(v.t)>=13*60||mins(v.t)<120);
export function held(e){ // plain words: what the systems hold for that person that day
  const o=[]; const rng=(vs)=>{const t=vs.map(v=>v.t).sort((a,b)=>(mins(a)<120?mins(a)+1440:mins(a))-(mins(b)<120?mins(b)+1440:mins(b))); return t.length>1?`, ${t[0]} to ${t.at(-1)}`:`, ${t[0]}`;};
  if(e.visit)o.push(`${pl(e.visit.length,"Phoenix visit")}${rng(e.visit)}`);
  if(e.partner_visit)o.push(`on ${pl(e.partner_visit.length,"visit")} of ${[...new Set(e.partner_visit.map(v=>nm(v.rep)))].join(", ")}${rng(e.partner_visit)}`);
  if(e.own_visit)o.push(`${pl(e.own_visit.length,"own visit")}${rng(e.own_visit)}`);
  if(e.named_on_manager_visit)o.push(`named on ${pl(e.named_on_manager_visit.length,"visit")} of ${[...new Set(e.named_on_manager_visit.map(v=>nm(v.by)))].join(", ")}`);
  if(e.activity)o.push(...e.activity.map(a=>`day recorded as ${String(a.t).replace(/_/g," ")}${a.half?" (half day)":""}${a.note?`: “${a.note.trim().slice(0,120)}”`:""}`));
  if(e.day_record)o.push(...e.day_record.map(a=>`day record: ${a.t}`));
  if(e.old_visit){const t=new Map();for(const v of e.old_visit)t.set(v.vd==="Unknown"?"unnamed entry":String(v.vd).toLowerCase(),(t.get(v.vd==="Unknown"?"unnamed entry":String(v.vd).toLowerCase())??0)+v.n);o.push(`old CRM: ${[...t].map(([k,n])=>`${n} × ${k}`).join(", ")}`);}
  if(e.old_partner)o.push(`old CRM: on visits of ${[...new Set(e.old_partner.map(v=>nm(v.by)))].join(", ")}`);
  if(e.old_checkin)o.push(`old CRM: ${pl(e.old_checkin.reduce((a,v)=>a+v.n,0),"GPS check-in")}`);
  if(e.interview)o.push(`${pl(e.interview.length,"interview")}, ${e.interview.map(i=>i.t).sort().join(", ")}`);
  if(e.trip)o.push(`trip to ${e.trip.map(t=>t.to).filter(Boolean).join("; ").slice(0,90)} (${e.trip[0].st})`);
  if(e.trip_named_by_other)o.push(`named on a trip of ${[...new Set(e.trip_named_by_other.map(t=>nm(t.by)))].join(", ")} (${String(e.trip_named_by_other[0].st).replace(/_/g," ")})`);
  if(e.old_coaching||e.coaching_report)o.push("a coaching report");
  if(e.punch)o.push(`fingerprint ${e.punch[0].f}${e.punch[0].n>1?` to ${e.punch[0].l}`:""}`);
  if(e.leave_approved)o.push(...[...new Map(e.leave_approved.map(l=>[l.id,l])).values()].map(l=>`approved ${l.t.replace(/_/g," ")} leave${l.part==="am_only"?", morning":l.part==="pm_only"?", afternoon":""}${l.pay?` (${l.pay})`:""}`)); else if(e.old_leave)o.push("leave entered in the old CRM");
  if(e.excuse_approved)o.push("approved excuse");
  if(e.review_accepted||e.review_accepted_item)o.push("his review request was accepted later");
  if(e.review_rejected)o.push("review request refused");
  return o.map((t)=>t[0].toUpperCase()+t.slice(1));
}
export function verdict(x,d,e){
  const work=[]; const hand=/manual_hr|daily_day_review/.test(x.sys);
  const leave=(e.leave_approved??[]); const half=leave.length>0&&leave.every(l=>l.part&&l.part!=="full_day"); const part=half?(leave[0].part==="am_only"?"am":"pm"):null;
  const full=["visit","partner_visit","own_visit","named_on_manager_visit","activity","day_record","old_visit","old_partner","day_interview"].filter(k=>e[k]?.length);
  if(hand) return ["Typed by HR",""];
  if(x.cat==="fingerprint") return ["Fingerprint rule, not a visit check",""];
  if(x.sys==="holiday_bridge") return ["Holiday-bridge rule",""];
  if(e.review_accepted) return ["Cleared later","Review request accepted after it was shown"];
  if(/unpaid|insufficient/.test(x.cat)){
    if(!leave.length&&(x.n??1)===1&&x.days===0.5) return ["Stands","Half-day unpaid leave"];
    if(!half&&(leave.length||e.old_leave)){ if(leave.some(l=>l.pay==="paid"&&(l.part??"full_day")==="full_day")) return ["Check","The leave is now recorded as paid"]; if(full.length) return ["Check","Work is recorded on the leave day"]; if(e.old_checkin) return ["Check","GPS check-ins on the leave day, no visit report"]; return ["Stands","Approved unpaid leave, no work recorded"]; }
    if(half){ const own=phoenixHalf([...(e.visit??[]),...(e.partner_visit??[])],part); if(own.length) return ["Check",`${pl(own.length,"visit")} in the half that was on leave`]; return ["Stands",`Unpaid leave for the ${part==="am"?"morning":"afternoon"} only`]; }
    return ["Check","No approved leave found for this day"];
  }
  if(x.cat==="crm"){ if(full.length) return ["Check","Work is recorded that day"]; if(leave.some(l=>(l.part??"full_day")==="full_day")) return ["Check",`Approved ${leave[0].pay==="unpaid"?"unpaid":"paid"} leave on that day`]; if(e.trip) return ["Check","A company trip covers that day"]; if(e.old_checkin) return ["Check","GPS check-ins that day, no visit report"]; return ["Stands","Nothing recorded in any source"]; }
  if(x.cat==="crm_half_day"){ return ["Stands","One half worked, nothing in the other half"]; }
  return ["Stands",""];
}
export const charged=J("charged"); export const rec=J("rec"); export {emp,K,J};
if(process.argv[1].endsWith("verdict.mjs")){ const t={}; for(const x of charged) x.dates.forEach((d,i)=>{const e=x.evs[i]??{}; const [v,why]=verdict(x,d,e); const k=[x.g,v,why.replace(/\d+/g,"n")].join(" | "); t[k]=(t[k]??0)+1; if(v==="Check"||v==="Cleared later"||(x.cat==="crm_half_day"&&held(e).length===0))console.log([x.month,x.name,d,x.cat,x.charge,v,why,held(e).join("; ")].join(" | "));}); console.log(t);
 for(const l of J("leave").filter(l=>nm(l.r)==="Mohamed Nasr"&&l.a.startsWith("2026-08")))console.log(JSON.stringify(l)); }
