import fs from "fs";
const S=process.argv[2];const L=fs.readFileSync("G:/Recovered External Drive/_recovery/24 Dec 2026 - copied files.jsonl","utf8").split("\n").filter(Boolean).map(JSON.parse).filter(x=>/^[CD]:.Recovered 24 Dec 2026./i.test(x.src));
const rel=x=>x.dst.split("\\").slice(2);const out={files:[],damaged:[],wa:[],phx:[]};
for(const x of L){const r=rel(x);const g=r.slice(0,2).includes("PHX backup")?"phx":r.slice(0,3).includes("Mamy android whatsapp")?"wa":r[0].startsWith("_Damaged")?"damaged":"files";out[g].push({rel:r.join("/"),b:x.b,h:x.h})}
const rank=p=>/\.(nef|jpe?g|png|heic|webp|bmp|gif|cr2|arw|dng|psd|tiff?)$/i.test(p)?0:/\.(pdf|docx?|xls[xmb]?|ppt[xm]?|ppsx|csv|txt|rtf)$/i.test(p)?1:/\.(mp4|mov|avi|mkv|3gp|m4v)$/i.test(p)?2:/\.(mp3|wav|m4a|opus|ogg|au|aac|amr|wma)$/i.test(p)?3:4;
out.files.sort((a,b)=>rank(a.rel)-rank(b.rel)||a.b-b.b);out.damaged.sort((a,b)=>rank(a.rel)-rank(b.rel)||a.b-b.b);
for(const k in out){fs.writeFileSync(`${S}/up/${k}.json`,JSON.stringify(out[k]));console.log(k,out[k].length,(out[k].reduce((a,x)=>a+x.b,0)/2**30).toFixed(2)+" GB")}
