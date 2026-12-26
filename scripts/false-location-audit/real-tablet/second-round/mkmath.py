s=open('dexclass.py').read()
a="out.append(f'math v{a if o<0xb0 else a&15}')"
assert a in s
s=s.replace(a,"out.append(MN(o)+(f' v{a}=v{W[q+1]&255},v{W[q+1]>>8}' if o<0xb0 else f' v{a&15}=v{a&15},v{a>>4}'))")
s=s.replace("def uleb","def MN(o):\n    n=['add','sub','mul','div','rem']; k=(o-0xa6) if o<0xb0 else (o-0xc6); return ('f' if k<5 else 'd')+n[k%5]\ndef uleb",1)
open('dexmath.py','w').write(s)
