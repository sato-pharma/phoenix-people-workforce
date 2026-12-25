import fs from "fs";import {db,cloud} from "./lib.mjs";
const d=db();const c=cloud(d);d.close();
const sent=fs.readFileSync("../sent.jsonl","utf8").split("\n").filter(Boolean).map(JSON.parse);
for(const x of [sent[0],sent[3000],sent.at(-1),sent.at(-3)]){const y=c.get(x.rel);console.log(x.md5,x.ok,"|",y.id.slice(0,9),y.p.length,y.p.toString("latin1").replace(/[^\x20-\x7e]/g,"."))}
let hex=0,size=0;for(const x of sent){const y=c.get(x.rel);if(y.p.includes(Buffer.from(x.md5,"hex")))hex++;if(y.z===x.b)size++}console.log("raw md5 match",hex,"size match",size);
