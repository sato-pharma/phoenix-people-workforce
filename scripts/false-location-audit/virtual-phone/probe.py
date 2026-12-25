# tiny page the virtual phone opens: writes every position the browser hands over to readings.jsonl
import http.server,os
P=os.path.expanduser('~/phoenix/fake-gps-lab/readings.jsonl')
PAGE=b'''<!doctype html><meta name=viewport content="width=device-width"><title>probe</title><h3>Location probe</h3><pre id=o></pre><script>
const t=new URLSearchParams(location.search).get('t')||'';let n=0;const o=document.getElementById('o');
navigator.geolocation.watchPosition(p=>{n++;const c=p.coords;const r={t,n,lat:c.latitude,lon:c.longitude,acc:c.accuracy,alt:c.altitude,altAcc:c.altitudeAccuracy,head:c.heading,speed:c.speed,age:Date.now()-p.timestamp};o.textContent=JSON.stringify(r,null,1);fetch('/log',{method:'POST',body:JSON.stringify(r)})},e=>{o.textContent='ERR '+e.code+' '+e.message;fetch('/log',{method:'POST',body:JSON.stringify({t,err:e.code+' '+e.message})})},{enableHighAccuracy:true,maximumAge:0,timeout:30000});
</script>'''
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        b=self.rfile.read(int(self.headers.get('Content-Length',0))); open(P,'ab').write(b+b'\n'); self.send_response(204); self.end_headers()
    def do_GET(self): self.send_response(200); self.send_header('Content-Type','text/html'); self.end_headers(); self.wfile.write(PAGE)
http.server.ThreadingHTTPServer(('127.0.0.1',5599),H).serve_forever()
