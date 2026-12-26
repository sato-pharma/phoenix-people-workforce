import { readFileSync } from "node:fs";
const D = JSON.parse(readFileSync("live.json","utf8"));
console.log(Object.keys(D), JSON.stringify(D.customers[0]).slice(0,1500));
const seat = new Map(D.territories.map((t)=>[t.seatId,t])); const mean=(l)=>l.reduce((a,b)=>a+b,0)/l.length;
const rows=[];
for(const c of D.customers){const t=seat.get(c.seatId); if(!t||!c.closed.length||!c.codes) continue; const cns=t.line==="cns";
 const phs=(cns?c.phsOffice:c.phs).filter(p=>p.coded);
 for(const p of cns?c.office:c.products){const sm=c.closed.map(m=>p.months[m]??0), fm=c.closed.map(m=>phs.reduce((s,x)=>s+(x.months[m]?.[p.family]??0),0));
  rows.push({line:t.line,said:p.rx,sm,fm,closed:c.closed,n:phs.length,product:p.family});}}
const e=1e-9, pct=(n,l)=>n+" ("+(100*n/l.length).toFixed(1)+"%)";
const ways={avgSplit:r=>mean(r.sm)>=r.said-e,bestMonthSplit:r=>Math.max(...r.sm)>=r.said-e,lastMonthSplit:r=>r.sm.at(-1)>=r.said-e,totalSplit:r=>r.sm.reduce((a,b)=>a+b,0)>=r.said-e,avgWhole:r=>mean(r.fm)>=r.said-e,bestMonthWhole:r=>Math.max(...r.fm)>=r.said-e,totalWhole:r=>r.fm.reduce((a,b)=>a+b,0)>=r.said-e,everBought:r=>Math.max(...r.fm)>0};
const out={};for(const [k,f] of Object.entries(ways)){out[k]={};for(const l of ["all","anti_infective","cns","pedia"]){const x=l==="all"?rows:rows.filter(r=>r.line===l);out[k][l]=pct(x.filter(f).length,x)}}
console.table(out);
const b=rows.filter(r=>Math.max(...r.fm)>0);console.log("only where bought: avgSplit",pct(b.filter(ways.avgSplit).length,b),"avgWhole",pct(b.filter(ways.avgWhole).length,b),"bestWhole",pct(b.filter(ways.bestMonthWhole).length,b));
console.log([...new Set(rows.map(r=>r.closed.join(",")))]);
const nz=[1,2,3,4,5].map(n=>[n,rows.filter(r=>r.n===n).length]);console.log("pharmacies per potential",nz);
console.log("said median by line",["anti_infective","cns","pedia"].map(l=>{const s=rows.filter(r=>r.line===l).map(r=>r.said).sort((a,b)=>a-b);return [l,s[s.length>>1],mean(s).toFixed(1)]}));
