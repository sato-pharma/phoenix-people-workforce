import json,re,sys,datetime
from collections import defaultdict,Counter
import xlsxwriter
d=json.load(open('pend.json',encoding='utf8')); L={'cns':'CNS','pedia':'Pedia','anti_infective':'Anti Infective'}
clean=lambda s:re.sub(r'\s+',' ',re.sub(r'[\x00-\x1f\u200e\u200f\u202a-\u202e]',' ',s or '')).strip()
S={s['seatId']:s for s in d['seats']}; T={t['seat_id']:t for t in d['tree']}
pend=[r for r in d['rows'] if r['status']=='pending']; val=Counter(r['seat_id'] for r in d['rows'] if r['status']=='active')
G=defaultdict(list)
for r in pend: G[r['seat_id']].append(r)
seats=[]
for k,rs in G.items():
    s=S.get(k); t=T.get(k,{})
    seats.append(dict(id=k,line=L[rs[0]['line_code']],rep=clean(s and s['rep']) ,area=clean((s and s['area']) or t.get('area_name')) or k,manager=clean(s and s['manager']),n=len(rs),new=sum(r['origin']=='new' for r in rs),ok=val[k],rs=rs,board=bool(s)))
print('not on the board',[(s['id'],s['n']) for s in seats if not s['board']])
order={'CNS':0,'Pedia':1,'Anti Infective':2}
seats.sort(key=lambda s:(order[s['line']],s['rep']=='',-s['n'],s['area']))
json.dump([{k:v for k,v in s.items() if k!='rs'} for s in seats],open('seats.json','w',encoding='utf8'),ensure_ascii=False)
wb=xlsxwriter.Workbook('draft.xlsx',{'strings_to_numbers':False,'strings_to_formulas':False,'strings_to_urls':False}); wb.set_properties({'title':'PM customers not validated yet','author':'Phoenix Workforce','company':'Sato Pharma'})
NAVY,RULE='#0B1F3A','#C9D1DC'
def f(**k): return wb.add_format({'font_name':'Segoe UI','font_size':10,'valign':'top',**k})
rl=dict(bottom=1,bottom_color=RULE); R=dict(align='right',indent=1); title,sub=f(font_size=16,bold=True,font_color=NAVY),f(font_color='#5A6675')
hd=dict(bold=True,font_color=NAVY,bottom=2,bottom_color=NAVY,text_wrap=True,valign='vcenter'); H={'t':f(**hd),'b':f(**hd),'a':f(**hd,**R),'n':f(**hd,**R),'d':f(**hd,**R),'B':f(**hd,**R),'D':f(**hd,**R)}
K={'t':f(**rl,text_wrap=True),'b':f(**rl,bold=True,font_color=NAVY,text_wrap=True),'a':f(**rl,text_wrap=True,reading_order=2,**R),'n':f(**rl,num_format='#,##0',**R),'B':f(**rl,bold=True,font_color=NAVY,num_format='#,##0',**R),'d':f(**rl,**R),'D':f(**rl,num_format='d mmm yyyy',**R)}
tt,tn=f(bold=True,font_color=NAVY,top=2,top_color=NAVY),f(bold=True,font_color=NAVY,top=2,top_color=NAVY,num_format='#,##0',**R)
def sheet(name,head,notes,cols,rows,total=None):
    ws=wb.add_worksheet(name); ws.hide_gridlines(2); ws.set_row(0,26); ws.write_string(0,0,head,title)
    for i,n in enumerate(notes): ws.set_row(1+i,17); ws.write_string(1+i,0,n,sub)
    h=len(notes)+2; ws.set_row(h,34)
    for i,(c,w,k) in enumerate(cols): ws.set_column(i,i,w); ws.write_string(h,i,c,H[k])
    for r,row in enumerate(rows,h+1):
        need=1
        for i,(v,(c,w,k)) in enumerate(zip(row,cols)):
            if isinstance(v,(int,float)): ws.write_number(r,i,v,K[k])
            elif isinstance(v,datetime.date): ws.write_datetime(r,i,datetime.datetime(v.year,v.month,v.day),K[k])
            elif v: ws.write_string(r,i,v,K[k]); need=max(need,-(-len(v)*(1.05 if k!='a' else .95)//(w-2)))
            else: ws.write_blank(r,i,None,K[k])
        ws.set_row(r,18 if need<=1 else 16*int(need)+2)
    e=h+len(rows); ws.autofilter(h,0,e,len(cols)-1); ws.freeze_panes(h+1,1)
    if total:
        ws.set_row(e+1,20)
        for i,v in enumerate(total): ws.write_string(e+1,i,v,tt) if isinstance(v,str) else ws.write_number(e+1,i,v,tn) if v is not None else ws.write_blank(e+1,i,None,tt)
    ws.set_landscape(); ws.set_paper(9); ws.fit_to_pages(1,0); ws.repeat_rows(h); ws.set_margins(.4,.4,.5,.5); ws.set_footer('&L&8'+name+'&R&8Page &P of &N')
who=lambda s:s['rep'] or 'No rep now'
sheet('By rep','PM customers not validated yet, by rep',['On the list and still waiting for the rep to validate them, so Phoenix has no clinic location for them.','Read from Phoenix on 24 December 2026.'],
 [('Line',14,'t'),('Rep',26,'b'),('Area',28,'t'),('Manager',22,'t'),('Not validated',13,'B'),('Validated',12,'n'),('Carried over from the old list',17,'n'),('Added new',12,'n')],
 [(s['line'],who(s),s['area'],s['manager'],s['n'],s['ok'],s['n']-s['new'] or None,s['new'] or None) for s in seats],('Total',None,None,None,len(pend),sum(s['ok'] for s in seats),sum(s['n']-s['new'] for s in seats),sum(s['new'] for s in seats)))
mon='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
def day(x): return datetime.date.fromisoformat(x[:10])
for l in L.values():
    rows=[]
    for s in seats:
        if s['line']!=l: continue
        for r in sorted(s['rs'],key=lambda r:clean(r['name'])): rows.append((who(s),s['area'],clean(r['name']),clean(r['speciality']),r['grade'],'Added new' if r['origin']=='new' else 'Old list',day(r['created_at'])))
    sheet(l,f'{l}: customers not validated yet',['Reps with the most first, then the areas with no rep.'],[('Rep',26,'b'),('Area',28,'t'),('Customer',36,'a'),('Speciality',24,'t'),('Class',8,'d'),('Came from',13,'t'),('On the list since',16,'D')],rows)
wb.close()
c=defaultdict(lambda:[0,0,0])
for s in seats: x=c[s['line']]; x[0]+=s['n']; x[1]+=s['n'] if s['rep'] else 0; x[2]+=0 if s['rep'] else s['n']
print(dict(c),len(pend),'reps',sum(bool(s['rep']) for s in seats),'areas with no rep',sum(not s['rep'] for s in seats))
for s in seats: print(s['line'],'|',who(s),'|',s['area'],'|',s['n'],'|',s['ok'])
