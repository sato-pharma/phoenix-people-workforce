const r=JSON.parse(require("fs").readFileSync(process.argv[2]));
const d=x=>x?new Date(x).toISOString().slice(0,10):"-";
const f=x=>[x.name,x.area,x.id,x.prov+(x.status==="shared_fallback"?" FALLBACK":""),"set "+d(x.set),`pharm ${x.pharm}`,`ev ${x.ev} (gps ${x.gps}) near ${x.near}`,`cluster ${x.cluster} (gps ${x.clGps}) at ${x.km?.toFixed(1)}km ${x.cl?x.cl.lat.toFixed(4)+","+x.cl.lng.toFixed(4):""}`,x.towns,`shops ${x.s}/${x.p} off ${x.shopFar} last ${d(x.last)}`].join(" | ");
console.log("no pin",r.filter(x=>x.nopin).map(x=>x.name+" "+x.id));
const a=r.filter(x=>!x.nopin&&x.km>4&&x.cluster>=3&&x.cluster>=1.5*Math.max(1,x.near)).sort((p,q)=>q.pharm-p.pharm);
console.log("\nA pharmacies bunch >4km from the point:",a.length);a.forEach(x=>console.log(f(x)));
const b=r.filter(x=>!x.nopin&&!a.includes(x)&&x.shopFar>=3&&x.shopFar>=0.5*x.p).sort((p,q)=>q.shopFar-p.shopFar);
console.log("\nB shops found round Google's own town, not the point:",b.length);b.forEach(x=>console.log(f(x)));
const c=r.filter(x=>x.status==="shared_fallback");console.log("\nC shared fallback:",c.length);c.forEach(x=>console.log(f(x)));
