// Saves the running uploader's own list of what it sent (its Map of file -> {bytes, md5}), read-only, through node's inspector.
import fs from "fs";
const pid=Number(process.argv[2]),out=process.argv[3];
process._debugProcess(pid);
let list;for(let i=0;i<20&&!list;i++){await new Promise(r=>setTimeout(r,500));for(const p of [9229,9230,9231]){try{const l=await (await fetch(`http://127.0.0.1:${p}/json/list`)).json();if(l.some(x=>/feed\.mjs/.test(x.url+x.title))){list=l;break}}catch{}}}
if(!list){console.log("no inspector answer");process.exit(1)}
const ws=new WebSocket(list[0].webSocketDebuggerUrl);await new Promise((a,b)=>{ws.onopen=a;ws.onerror=b});
let id=0;const wait=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id)wait.get(m.id)?.(m)};
const send=(method,params={})=>new Promise(r=>{const k=++id;wait.set(k,r);ws.send(JSON.stringify({id:k,method,params}))});
const proto=await send("Runtime.evaluate",{expression:"Map.prototype"});
const q=await send("Runtime.queryObjects",{prototypeObjectId:proto.result.result.objectId});
const r=await send("Runtime.callFunctionOn",{objectId:q.result.objects.objectId,returnByValue:true,functionDeclaration:`function(){let best=null;for(const m of this){if(m.size>1000){const v=m.values().next().value;if(v&&v.md5&&v.rel&&(!best||m.size>best.size))best=m}}return best?JSON.stringify([...best.values()]):null}`});
const v=r.result?.result?.value;if(!v){console.log("not found",JSON.stringify(r).slice(0,300));process.exit(1)}
const a=JSON.parse(v);fs.writeFileSync(out,a.map(x=>JSON.stringify({rel:x.rel,b:x.b,md5:x.md5,ok:x.ok})).join("\n")+"\n");
console.log("saved",a.length,"files,",(a.reduce((s,x)=>s+x.b,0)/2**30).toFixed(2),"GB, arrived",a.filter(x=>x.ok).length);ws.close();process.exit(0)
