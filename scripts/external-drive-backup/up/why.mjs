import fs from "fs";import {db,cloud} from "./lib.mjs";
const d=db();const c=cloud(d);
console.log("roots",d.prepare("select stable_id,id,trashed,is_tombstone,local_title from items where local_title=?").all("Recovered External Drive"));
console.log("cloud files",c.size,"first",[...c.keys()].slice(0,2));d.close();
const sent=fs.readFileSync("../sent.jsonl","utf8").split("\n").filter(Boolean).map(JSON.parse);
let has=0,loc=0,md=0;for(const x of sent){const y=c.get(x.rel);if(!y)continue;has++;if(y.id.startsWith("local"))loc++;if(y.p.includes(Buffer.from(x.md5)))md++}
console.log("sent",sent.length,"found",has,"still local",loc,"md5 match",md);
const y=c.get(sent[0].rel);console.log(sent[0].rel,y&&{id:y.id.slice(0,12),z:y.z,plen:y.p.length});
