import json,sys,os,re
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import xlsxwriter
from xlsxwriter.utility import xl_rowcol_to_cell as at
src,out=sys.argv[1:3]; ONLY=sys.argv[3] if len(sys.argv)>3 else None
D=json.load(open(src,encoding="utf-8")); os.makedirs(out,exist_ok=True)
MONTH=["","January","February","March","April","May","June","July","August","September","October","November","December"]
when=datetime.fromisoformat(D["readAt"].replace("Z","+00:00")).astimezone(ZoneInfo("Africa/Cairo"))
stamp=f"{when.day} {MONTH[when.month]} {when.year}, {when.hour%12 or 12}:{when.minute:02d} {'AM' if when.hour<12 else 'PM'} Cairo time"
INK={"anti_infective":("#001641","#0253a6"),"cns":("#0f3a1a","#3d7f2d"),"pedia":("#0a4645","#2a7a69")}
RED="#c00014"; GREY="#6b7780"; LINE="#cfd6dc"
def shared(k):
    if k<=1: return ""
    if k==2: return " (مشتركة بين دكتورين)"
    return f" (مشتركة بين {k} {'دكاترة' if k<=10 else 'دكتور'})"
def numfmt(v):
    if v==0: return "0"
    if v<0.05: return '"<0.1"'
    return "#,##0" if abs(v-round(v))<1e-9 else "#,##0.0"
def pctfmt(v):
    if v==0 or v>=1: return "0%"
    if v<0.01: return '"<1%"'
    return "0.0%" if v>=0.99 else "0%"
for key,L in D["lines"].items():
    if ONLY and key!=ONLY: continue
    ink,done=INK[key]; last=MONTH[int(L["months"][-1][5:])]; first=MONTH[int(L["months"][0][5:])]; n=len(L["months"])
    path=os.path.join(out,f"{L['file']} - Potential accuracy by doctor - {when.day} {MONTH[when.month][:3]} {when.year}.xlsx")
    wb=xlsxwriter.Workbook(path); wb.set_calc_mode("auto"); cache={}
    def F(**k):
        t=tuple(sorted(k.items()))
        if t not in cache: cache[t]=wb.add_format({"font_name":"Segoe UI","font_size":10,"valign":"vcenter","font_color":"#0a1322",**k})
        return cache[t]
    idx=wb.add_worksheet("All reps"); used={"all reps"}; rows=[]
    for r in sorted(L["reps"],key=lambda r:r["name"]):
        if not r["doctors"]: rows.append((r,None,None)); continue
        tab=re.sub(r"[\[\]:*?/\\']","",r["name"])[:31]; b=tab; i=2
        while tab.lower() in used: tab=f"{b[:28]} {i}"; i+=1
        used.add(tab.lower()); ws=wb.add_worksheet(tab); ws.hide_gridlines(2); ws.set_tab_color(done)
        for c,w in enumerate([50,17,12,13,18,14,14]): ws.set_column(c,c,w)
        ws.set_row(0,30); ws.write(0,0,r["name"],F(bold=True,font_size=18,font_color=ink)); ws.merge_range(0,5,0,6,"",F()); ws.write_url(0,5,"internal:'All reps'!A1",F(font_color=done,underline=1,align="right"),"Back to all reps")
        jp=[p for d in r["doctors"] if d["judged"] for p in d["products"]]; pots=sum(len(d["products"]) for d in r["doctors"])
        ws.write(1,0,f"{' and '.join(r['areas'])}  ·  District manager: {r['dm']}  ·  {len(r['doctors'])} doctors  ·  {pots} potentials",F(font_color=GREY))
        top=5; end=top+pots-1
        ws.set_row(2,24); ws.write(2,0,"Accuracy of this rep, the average of the rows below",F(bold=True,font_size=11))
        A=lambda k:sum(min(1,p[k]/p["said"]) for p in jp)/len(jp) if jp else 0
        for c,k in ((5,"last"),(6,"avg")):
            if jp: ws.write_formula(2,c,f"=AVERAGE({at(top,c)}:{at(end,c)})",F(bold=True,font_size=14,align="right",font_color=ink,num_format="0.0%"),A(k))
        ws.set_row(4,34)
        for c,h in enumerate(["Doctor, and the pharmacies linked","Product","Rep input\na month",f"{last}\nclosing",f"Average\n{first} to {last}",f"Accuracy on\n{last}","Accuracy on\nthe average"]):
            ws.write(4,c,h,F(bold=True,font_size=9.5,font_color="#ffffff",bg_color=ink,text_wrap=True,align="left" if c<2 else "right"))
        ws.freeze_panes(5,1); row=top; breaks=[]; ROOM=1170; left=ROOM-103  # printed at 63%: a doctor is never split over two pages
        for d in r["doctors"]:
            P=d["products"]; shops=[s["name"]+("" if s["coded"] else " (بدون كود)")+(shared(s["doctors"]) if s["coded"] else "") for s in d["shops"]]
            need=20+sum(15*(1+len(s)//52) for s in shops)+7; h=max(19,need/len(P))
            if h*len(P)>left: breaks.append(row); left=ROOM
            left-=h*len(P)
            cell=F(text_wrap=True,align="right",valign="top",reading_order=2,bottom=1,bottom_color=LINE,font_size=9.5)
            if len(P)>1: ws.merge_range(row,0,row+len(P)-1,0,"",cell)
            bits=[F(bold=True,font_size=11.5,font_color=ink),d["name"]]
            for s in shops: bits+=[F(font_size=9.5,font_color="#3a464f"),"\n"+s]
            if shops: ws.write_rich_string(row,0,*bits,cell)
            else: ws.write(row,0,d["name"],cell)
            for i,p in enumerate(P):
                ws.set_row(row,h); e=dict(bottom=1,bottom_color=LINE if i==len(P)-1 else "#edf0f3")
                ws.write(row,1,p["name"],F(bold=True,indent=1,**e)); ws.write_number(row,2,p["said"],F(bold=True,num_format="#,##0",**e))
                if not d["judged"]:
                    for c in range(3,7): ws.write(row,c,"No code",F(font_color=GREY,align="right",**e))
                else:
                    for c,k in ((3,"last"),(4,"avg")): ws.write_number(row,c,p[k],F(num_format=numfmt(p[k]),font_color=GREY if p[k]==0 else "#0a1322",**e))
                    for c,k,z in ((5,"last","noneLast"),(6,"avg","noneAvg")):
                        v=min(1,p[k]/p["said"]); col=done if v>=1 else GREY if p[z] or v==0 else RED
                        ws.write_formula(row,c,f"=MIN(1,{at(row,c-2)}/{at(row,2)})",F(bold=True,num_format=pctfmt(v),font_color=col,align="right",**e),v)
                row+=1
        assert row==end+1
        ws.set_paper(9); ws.set_portrait(); ws.set_print_scale(63); ws.set_h_pagebreaks(breaks); ws.repeat_rows(4); ws.set_margins(.4,.4,.5,.6); ws.print_area(0,0,end,6); ws.set_footer(f"&L{r['name']}&RPage &P of &N")
        rows.append((r,tab,(end+1,jp,pots)))
    # the first tab
    ws=idx; ws.hide_gridlines(2); ws.set_tab_color(ink)
    for c,w in enumerate([27,27,24,13,11,14,14,18,18,20]): ws.set_column(c,c,w)
    ws.set_row(0,32); ws.write(0,0,f"{L['file']}: potential accuracy by doctor",F(bold=True,font_size=20,font_color=ink)); ws.write(1,0,f"Read {stamp}. Click a rep to see the doctors.",F(font_color=GREY))
    ws.set_row(3,46)
    for c,h in enumerate(["Medical representative","Area","District manager","Doctors with\na potential","Potentials",f"Accuracy on\n{last}",f"Accuracy on\nthe average",f"Reached the input\nin {last}","Reached the input\non average","Pharmacies never\nbought the product"]):
        ws.write(3,c,h,F(bold=True,font_size=9.5,font_color="#ffffff",bg_color=ink,text_wrap=True,align="left" if c<3 else "right"))
    ws.freeze_panes(4,1)
    S=lambda x,k:sum(min(1,p[k]/p["said"]) for p in x[2][1])/len(x[2][1]) if x[2] and x[2][1] else -1
    rows.sort(key=lambda x:(-S(x,"avg"),x[0]["name"])); y=4
    for x in rows:
        r,tab,m=x; e=dict(bottom=1,bottom_color="#e4e9ee"); ws.set_row(y,21); ws.write(y,1," and ".join(r["areas"]),F(**e)); ws.write(y,2,r["dm"],F(**e)); ws.write_number(y,3,len(r["doctors"]),F(**e))
        if not tab:
            ws.write(y,0,r["name"],F(bold=True,**e)); ws.write_number(y,4,0,F(**e))
            for c in range(5,10): ws.write(y,c,"No potential yet",F(font_color=GREY,align="right",**e))
            y+=1; continue
        ws.write_url(y,0,f"internal:'{tab}'!A1",F(bold=True,font_color=ink,underline=1,**e),r["name"]); end,jp,pots=m
        ws.write_number(y,4,pots,F(num_format="#,##0",**e)); R=lambda c:f"'{tab}'!{at(5,c)}:{at(end-1,c)}"
        for c,s,k in ((5,5,"last"),(6,6,"avg")): ws.write_formula(y,c,f"=AVERAGE({R(s)})",F(bold=True,num_format='0%' if S(x,k)==0 else '"<0.1%"' if S(x,k)<0.0005 else '0.0%',align="right",**e),S(x,k))
        for c,s,k in ((7,5,"last"),(8,6,"avg")): ws.write_formula(y,c,f'=COUNTIF({R(s)},">=1")',F(num_format="#,##0",align="right",**e),sum(p[k]>=p["said"] for p in jp))
        ws.write_number(y,9,sum(p["noneAvg"] for p in jp),F(num_format="#,##0",align="right",**e)); y+=1
    ws.autofilter(3,0,y-1,9)
    allp=[p for x in rows if x[2] for p in x[2][1]]; e=dict(top=2,top_color=ink,bold=True); ws.set_row(y,24)
    ws.write(y,0,"The whole line",F(**e)); [ws.write_blank(y,c,None,F(**e)) for c in (1,2)]
    for c in (3,4,7,8,9):
        v={3:sum(len(x[0]["doctors"]) for x in rows),4:sum(x[2][2] for x in rows if x[2]),7:sum(p["last"]>=p["said"] for p in allp),8:sum(p["avg"]>=p["said"] for p in allp),9:sum(p["noneAvg"] for p in allp)}[c]
        ws.write_formula(y,c,f"=SUM({at(4,c)}:{at(y-1,c)})",F(num_format="#,##0",align="right",**e),v)
    for c,k in ((5,"last"),(6,"avg")): ws.write_number(y,c,sum(min(1,p[k]/p["said"]) for p in allp)/len(allp),F(num_format="0.0%",align="right",**e))
    notes=[("How to read it",None),(f"Accuracy = boxes sold ÷ rep input. Sold the same or more = 100%.",None),(f"{last} closing: the boxes sold in {last} alone. Average: {first} to {last} added up, divided by {n}.",None),("A pharmacy shared by several doctors is split between them by their prescriptions, so a doctor gets part of its sales."+(" Each pharmacy's share of its area's Office boxes is counted." if key=="cns" else ""),None),
      ("Green or blue: reached the input." if key=="anti_infective" else "Green: reached the input.",done),("Red: sold less than the input.",RED),("Grey: the linked pharmacies bought none of the product, so they may be the wrong pharmacies.",GREY),("The accuracy of a rep, and of the line, is the average of all the potentials that could be judged. No code: the doctor's pharmacies have no distributor code yet.",None)]
    if key=="anti_infective": notes[4]=("Blue: reached the input.",done)
    for i,(t,c) in enumerate(notes): ws.write(y+2+i,0,t,F(bold=i==0 or bool(c),font_color=c or ("#0a1322" if i==0 else "#3a464f")))
    ws.set_paper(9); ws.set_landscape(); ws.fit_to_pages(1,1); ws.activate(); wb.close()
    print(L["file"],len(rows),"reps",len(allp),"potentials","accuracy last %.1f avg %.1f"%tuple(100*sum(min(1,p[k]/p["said"]) for p in allp)/len(allp) for k in("last","avg")),os.path.getsize(path)//1024,"KB")
