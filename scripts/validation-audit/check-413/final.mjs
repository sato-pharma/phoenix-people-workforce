import fs from 'fs';
const w=JSON.parse(fs.readFileSync('weak.json','utf8'));
const G={family:[66,129,213,253,280,304,313,333],other:[63,113,114,209,240,255,287,290,345,363,368,383],building:[5,16,56,79,91,162,163,164,170,284,285,286,288,289,294,354,360,364,366,374,378],nosign:[70,71,93,237,371,375],paper:[1,34,43,292,295,318,327,389,406],unreadable:[17,21,84,86,115,193,269]};
const all=Object.values(G).flat();if(new Set(all).size!==all.length)throw 'dup';
const by={};let t={};
for(const [g,a] of Object.entries(G)){const c={};for(const n of a){const x=w[n-1];const d=x.review?.decided_by_hr_id;c[d]=(c[d]??0)+1;t[d]=(t[d]??0)+1;(by[x.seat_id]??=[]).push([n,x.customer.name,g,d]);}console.log(g,a.length,c);}
console.log('total',all.length,t,'seats',Object.keys(by).length,'sound',w.length-all.length,'doctors',new Set(w.map(x=>x.customer_id)).size);
for(const [k,v] of Object.entries(by).sort())console.log(k,v.map(x=>x.join(' ')).join(' ; '));
fs.writeFileSync('final.json',JSON.stringify(all.map(n=>({n,group:Object.keys(G).find(g=>G[g].includes(n)),customer_id:w[n-1].customer_id,place_id:w[n-1].id,name:w[n-1].customer.name,seat:w[n-1].seat_id,by:w[n-1].review?.decided_by_hr_id})),null,1));
