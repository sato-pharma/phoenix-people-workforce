import json,datetime as dt
from openpyxl import Workbook
from openpyxl.styles import Font,Alignment,Border,Side,PatternFill
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.table import Table
D=json.load(open("out/sheet.json",encoding="utf-8")); OUT=r"F:\Phoenix Workforce\Deductions Audit\Rep deductions audit, July to December 2026.xlsx"
import os; os.makedirs(os.path.dirname(OUT),exist_ok=True)
NAVY="0F2747"; GREY="5B6675"; RED="9B1C1C"; line=Side(style="thin",color="D5DAE1"); strong=Side(style="medium",color=NAVY); Z=PatternFill("solid",fgColor="F3F5F8")
F=lambda **k:Font(name="Segoe UI",size=k.pop("size",10),**k); W=Alignment(wrap_text=True,vertical="top",indent=1); wb=Workbook()
def title(ws,t,sub,n):
    ws.sheet_view.showGridLines=False; ws["A1"]=t; ws["A1"].font=F(size=15,bold=True,color=NAVY); ws["A1"].alignment=Alignment(indent=1,vertical="center"); ws["A2"]=sub; ws["A2"].font=F(color=GREY); ws["A2"].alignment=W; ws.merge_cells(start_row=2,start_column=1,end_row=2,end_column=n); ws.row_dimensions[1].height=26; ws.row_dimensions[2].height=32
def head(ws,r,cols):
    for i,c in enumerate(cols,1):
        x=ws.cell(r,i,c); x.font=F(bold=True,color=NAVY); x.border=Border(bottom=strong); x.alignment=Alignment(wrap_text=True,vertical="bottom",**({"horizontal":"right"} if c.startswith("EGP") or c=="Days on payslips" else {"horizontal":"left","indent":1}))
    ws.row_dimensions[r].height=32
def est(v,w): return sum(max(1,-(-len(p)//max(1,int((w-2)*1.12)))) for p in str(v).split("\n"))
def put(ws,r,vals,widths,red=None,zebra=False,bold=False):
    h=1
    for i,v in enumerate(vals,1):
        c=ws.cell(r,i,v); c.font=F(bold=bold,color=RED if red==i else "1B2430"); c.alignment=W; c.border=Border(bottom=line)
        if zebra: c.fill=Z
        if isinstance(v,dt.date): c.number_format="ddd d mmm yyyy"; c.alignment=Alignment(horizontal="left",vertical="top",indent=1)
        elif isinstance(v,float): c.number_format="#,##0.00"; c.alignment=Alignment(horizontal="right",vertical="top")
        elif isinstance(v,int): c.alignment=Alignment(horizontal="right",vertical="top")
        else: h=max(h,est(v or "",widths[i-1]))
    ws.row_dimensions[r].height=15*h+3
def setup(ws,widths,hr,land=True):
    for i,w in enumerate(widths,1): ws.column_dimensions[L(i)].width=w
    if hr: ws.freeze_panes=ws.cell(hr+1,1); ws.print_title_rows=f"{hr}:{hr}"
    ws.page_setup.orientation="landscape"; ws.page_setup.paperSize=9; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True; ws.page_margins.left=ws.page_margins.right=0.4
day=lambda s:dt.date.fromisoformat(s) if s else None
def section(ws,r,t,n):
    c=ws.cell(r,1,t); c.font=F(size=12,bold=True,color=NAVY); c.alignment=Alignment(indent=1,vertical="center"); ws.row_dimensions[r].height=22
# ---------- Answer
ws=wb.active; ws.title="Answer"; wd=[17,42,24,24,34]; title(ws,"Hany Saad, then every rep's deductions","Read from the live system on 24 December 2026. No past month was changed.",5)
r=4; section(ws,r,"Where Hany Saad was",5); r+=1; head(ws,r,["Day","What the system holds","Phoenix proposes today","After the fix","What is left"]); r+=1
H=json.load(open("hany.json",encoding="utf-8"))
for i,h in enumerate(H): put(ws,r,[day(h[0])]+h[1:],wd,zebra=i%2==1); r+=1
r+=1; section(ws,r,"Reps, July to November",5); r+=1; head(ws,r,["Month","Result","Days on payslips","EGP on payslips","Days worth a second look"]); r+=1
on=lambda x:x["charge"].startswith("On the payslip") or x["charge"].startswith("Deducted")
tot=[0,0.0,0,0.0]
for i,(mk,m) in enumerate([("2026-07","July"),("2026-08","August"),("2026-09","September"),("2026-10","October"),("2026-11","November")]):
    a=[x for x in D["rows"] if x["g"]=="Rep" and x["mk"]==mk and on(x)]; c=[x for x in a if x["v"]=="Check"]; h=[x for x in a if x["v"]=="Typed by HR"]; b=[x for x in a if x["charge"].startswith("Deducted")]
    amt=round(sum(x["amt"] for x in a),2); ca=round(sum(x["amt"] for x in c),2); tot[0]+=len(a);tot[1]+=amt;tot[2]+=len(c);tot[3]+=ca
    put(ws,r,[m,f"{len(a)-len(c)-len(b)-len(h)} stand"+(f", {len(h)} typed by HR" if h else "")+(f", {len(b)} paid back" if b else ""),len(a),amt,f"{len(c)} day{'s' if len(c)!=1 else ''}, EGP {ca:,.0f}"],wd,zebra=i%2==1); r+=1
put(ws,r,["Total","",tot[0],round(tot[1],2),f"{tot[2]} days, EGP {tot[3]:,.0f}"],wd,bold=True); r+=2
section(ws,r,"What the audit found",5); r+=1
for t in json.load(open("found.json",encoding="utf-8")):
    ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=5); c=ws.cell(r,1,t); c.font=F(color="1B2430"); c.alignment=W; ws.row_dimensions[r].height=15*est(t,134)+6; r+=1
setup(ws,wd,None)
# ---------- days
def days(name,sub,rows,cols,vals,widths,redtest):
    ws=wb.create_sheet(name); title(ws,name,sub,len(cols)); head(ws,4,cols); r=5
    for i,x in enumerate(rows): put(ws,r,vals(x),widths,red=redtest(x),zebra=i%2==1); r+=1
    ws.auto_filter.ref=f"A4:{L(len(cols))}{r-1}"; setup(ws,widths,4); return ws
cols=["Month","Day","Name","Line","Deduction","EGP","Payslip","What the system holds for that day","Verdict","Why"]; wd2=[10,18,24,18,26,11,28,46,13,38]
vals=lambda x:[x["month"],day(x["day"]),x["name"],x["line"],x["kind"],float(x["amt"]),x["charge"],x["held"],x["v"],x["why"]]
red=lambda x:9 if x["v"]=="Check" else None
days("Reps",f"Every deducted day of a medical rep, July to November. “Check” means the system holds something for a day that was deducted.",[x for x in D["rows"] if x["g"]=="Rep"],cols,vals,wd2,red)
days("Field managers","District, regional and national managers, July to November.",[x for x in D["rows"] if x["g"]!="Rep"],cols,vals,wd2,red)
days("December so far","What Phoenix would propose for 1 to 23 December with the fix in. Nothing here is charged yet.",sorted(D["dec"],key=lambda x:(x["g"]!="Rep",x["name"],x["day"])),["Role","Day","Name","Line","Deduction","EGP","What the system holds for that day","Verdict","Why"],lambda x:["Rep" if x["g"]=="Rep" else "Manager",day(x["day"]),x["name"],x["line"],x["kind"],float(x["amt"]),x["held"],x["v"],x["why"]],[10,18,24,18,30,11,50,11,40],lambda x:8 if x["v"]=="Check" else None)
days("Payslip check","Each month's payslip beside the Phoenix deductions behind it, reps and field managers.",D["pay"],["Month","Name","Role","Line","Payslip column","EGP in Phoenix","EGP on the payslip","Result"],lambda x:[x["month"],x["name"],"Rep" if x["g"]=="Rep" else "Manager",x["line"],x["col"],float(x["phx"]),float(x["paid"]),x["why"]],[10,26,12,18,17,14,14,64],lambda x:8 if not x["why"].startswith("Matches") else None)
ws=wb.create_sheet("Gaps fixed"); title(ws,"Gaps fixed","In pull request 1583. They take effect once it is merged.",3); head(ws,4,["Gap","What happened","Now"]); r=5
for i,x in enumerate(json.load(open("gaps.json",encoding="utf-8"))): put(ws,r,x,[34,62,62],zebra=i%2==1); r+=1
setup(ws,[34,62,62],4)
wb.save(OUT); print(OUT,[ (w.title,w.max_row) for w in wb])
