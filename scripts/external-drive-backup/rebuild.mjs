// Rewrites the backup's tools from this session's own record.
import fs from "fs";const T="C:/Users/satoh/.claude/projects/F--Phoenix-Workforce-phoenix-workforce/a0cee446-291c-483e-a16c-6efa2ee11754.jsonl",U="C:/Users/satoh/.claude/scripts/external-drive-backup/up/";
const OLD="C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/a0cee446-291c-483e-a16c-6efa2ee11754/scratchpad/up";
const want=new Set([1836,2859,3867,3989,5047,5076]),got={};let n=0;for(const l of fs.readFileSync(T,"utf8").split("\n")){n++;if(want.has(n))for(const b of JSON.parse(l).message.content)if(b.type==="tool_use")got[n]=b.input.content??b.input.command}
const doc=(k,name)=>{const t=got[k];const i=t.indexOf("/"+name+'" <<\'');if(i<0)throw new Error("not found "+name);const q=t.indexOf("'",i)+1,z=t.indexOf("'",q),word=t.slice(q,z),from=t.indexOf("\n",z)+1,to=t.indexOf("\n"+word,from);return t.slice(from,to)+"\n"};
const one=(s,a,b)=>{if(s.split(a).length!==2)throw new Error("anchor "+a.slice(0,50));return s.replace(a,()=>b)};
const w=(f,s,bom)=>{fs.writeFileSync(U+f,(bom?String.fromCharCode(0xFEFF):"")+s);console.log(f,s.length)};
w("plan.mjs",doc(2859,"plan.mjs"));w("lib.mjs",one(doc(2859,"lib.mjs"),"i.proto p from","cast(i.proto as blob) p from"));w("wear-helper.ps1",doc(5047,"wear-helper.ps1"),1);w("wear-step.ps1",doc(5047,"wear-step.ps1"),1);w("wear-say.py",doc(5076,"wear-say.py"));
let e=doc(1836,"eject.ps1");const a="foreach($i in 1..4){";
const step=[
"if($Look){ 'LOOK ONLY: this is the drive that would be ejected'; exit 0 }",
`$old='${OLD}'`,
"$wd=if((Test-Path \"$old/wear.alive\") -and ((Get-Date)-(Get-Item \"$old/wear.alive\").LastWriteTime).TotalSeconds -lt 60){$old}else{$PSScriptRoot}",
"try{ & \"$PSScriptRoot/wear-step.ps1\" -Dir $wd; if($wd -ne $PSScriptRoot){ Copy-Item \"$wd/wear.json\",\"$wd/wear.log\" $PSScriptRoot -Force -EA SilentlyContinue } }catch{ \"wear: step failed, carrying on ($_)\" }",
a].join("\n");
e="param([switch]$Look)\n"+one(e,a,step).trimEnd()+"\nif($r -eq 0 -and $v -eq 0 -and -not (Test-Path G:/) -and -not (Test-Path L:/)){ 'EJECTED' } else { 'NOT EJECTED' }\n";w("eject2.ps1",e,1);
let m=one(got[3867]," Before you unplug the external drive, tell Claude: eject the drive.","");
// one empty answer from Windows is not the uploader's end: it must be gone three times running
m=one(m,"if (!now) for (;;) { let up = true; try { up = alive(); } catch {} if (!up) break; await sleep(60); }","if (!now) for (let gone = 0; gone < 3; ) { let up = true; try { up = alive(); } catch {} gone = up ? 0 : gone + 1; await sleep(gone ? 10 : 30); }");
m=one(m,"const last = fs.readFileSync(`${S}/up/feed.log`",`const F = "${OLD}";\nif (fs.existsSync(F + "/feed.log")) fs.copyFileSync(F + "/feed.log", S + "/up/feed.log");\n`+"const last = fs.readFileSync(`${S}/up/feed.log`");
m=one(m,"for (const l of fs.readFileSync(`${S}/up/state.jsonl`, \"utf8\").split(\"\\n\"))","const later = fs.existsSync(F + \"/state.jsonl\") ? fs.readFileSync(F + \"/state.jsonl\", \"utf8\") : \"\";\nfor (const l of (fs.readFileSync(S + \"/sent.jsonl\", \"utf8\") + later).split(\"\\n\"))");
w("end2.mjs",m);w("end2.sh",got[3989]);
