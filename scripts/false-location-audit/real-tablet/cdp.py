import json,sys,urllib.request,socket,base64,os,struct,time
v=json.load(urllib.request.urlopen('http://127.0.0.1:9222/json/version',timeout=6)); print(v.get('Browser'),v.get('Android-Package'))
u=v['webSocketDebuggerUrl']; path=u.split('9222',1)[1]
s=socket.create_connection(('127.0.0.1',9222),6); k=base64.b64encode(os.urandom(16)).decode()
s.sendall(f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {k}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode()); print(s.recv(4096).split(b'\r\n')[0])
def send(o):
    d=json.dumps(o).encode(); m=os.urandom(4); h=b'\x81'+(bytes([0x80|len(d)]) if len(d)<126 else b'\xfe'+struct.pack('>H',len(d)))+m; s.sendall(h+bytes(c^m[i%4] for i,c in enumerate(d)))
def recv():
    h=s.recv(2); n=h[1]&127
    if n==126: n=struct.unpack('>H',s.recv(2))[0]
    b=b''
    while len(b)<n: b+=s.recv(n-len(b))
    return b.decode()
send({"id":1,"method":"Browser.grantPermissions","params":{"origin":"http://localhost:5599","permissions":["geolocation"]}}); print(recv())
send({"id":2,"method":"Target.createTarget","params":{"url":"http://localhost:5599/?t="+sys.argv[1]}}); print(recv()); time.sleep(int(sys.argv[2]))
r=[json.loads(l) for l in open(os.path.expanduser('~/phoenix/fake-gps-lab/readings.jsonl'))]; r=[x for x in r if x['t']==sys.argv[1]]
print(len(r),'points',len({(x.get('lat'),x.get('lon')) for x in r})); [print(x) for x in r[:1]+r[-2:]]
