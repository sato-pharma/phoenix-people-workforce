import json,base64,sys,struct
j=json.load(open(sys.argv[1],encoding="utf-8-sig")); g=lambda k: base64.b64decode(j[k]) if j.get(k) else b""
now=struct.unpack_from("<H",g("smart"),0)[0]; d=g("smart")
hours=next(int.from_bytes(d[2+12*k+5:2+12*k+9],"little")&0xffff for k in range(30) if d[2+12*k]==9)
e=g("errors"); print("checksum",sum(e)%256==0,"newest entry",e[1],"count",struct.unpack_from("<H",e,452)[0],"hours now",hours)
for i in range(5):
    b=e[2+90*i:92+90*i]; r=b[60:]
    if any(b): 
        h=struct.unpack_from("<H",r,28)[0]; lba=r[3]|r[4]<<8|r[5]<<16|(r[6]&15)<<24
        print(f"entry {i+1}: hour {h}, {hours-h} running hours ago; error 0x{r[1]:02x} status 0x{r[7]:02x} lba28 {lba}; command 0x{b[48+7]:02x}")
t=g("selftests"); print("self-tests checksum",sum(t)%256==0)
for i in range(21):
    b=t[2+24*i:26+24*i]
    if any(b): print(f"self-test {i+1}: type {b[0]} result {b[1]>>4} at hour {struct.unpack_from('<H',b,2)[0]}")
