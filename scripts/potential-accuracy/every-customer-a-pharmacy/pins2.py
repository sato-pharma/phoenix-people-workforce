"""The proven pins: the Maps listing, its feature id, the sheet codes that are it, and why. m = metres Maps showed from the place in open.json."""
import json
M={(m['fid'],tuple(m['at'])):m for m in json.load(open('maps.json',encoding='utf8'))}; first={}
for (f,at),m in M.items(): first.setdefault(f,m)
P=[
("0x14f701fd605bc125:0xef718b62a75fd4e4","IS:360311","المدينة, الرياض in its address","town"),
("0x14f7013765ad4917:0xc88a1c46c2fe2639","IS:387019","full name and the same map id",""),
("0x14f7010008deb06f:0x9a86f33153b9cacd","PS:1562659","three names of the owner agree",""),
("0x14f701503c718cfb:0x59414e17ed46fa7d","PS:1569899","full name and the same map id",""),
("0x145971006771dd77:0x8649e54b6108de10","PS:1511439","the only William in Sanhur, new in both","town"),
("0x1459713c0144e46b:0xfc0019b90cf29249","PS:1511412","the only Abdel Tawab in Sanhur","town"),
("0x14597904d5716e9d:0x9d48d5f019e20824","PS:1533984","full name, village and the same map id",""),
("0x145979005fc1eb0f:0x568da042112d5036","PS:1552705","full name, village and the same map id",""),
("0x14f70b6b4f555073:0xda993b7dadd93eb6","PS:1506261","full name and the same street, El Gomhoria",""),
("0x14f70b34822011a8","PS:1547434","","skip"),
("0x14f5dfbc13f66191:0x6345c61495389afd","PS:1560090","full name and the same map id",""),
("0x14f5df003e529f3f:0x1c17fb2fe1f3547c","PS:1550482","full name and the same map id",""),
("0x1458413be80d13b1:0xb4841de08d6dbd6a","PS:1548816 IS:422897","name and street",""),
("0x14584124ea4aceb3:0x9c67ce5323048c4","PS:1504639","name, street and the same map id",""),
("0x14f711b978434265:0x8481e58ee12ef3f4","PS:1548197","full name and the same map id",""),
("0x14f7ab9bc9d5a687:0x659f3c24bb4c4cbf","PS:1563724 IS:364301","name and street, El Masnaa",""),
("0x14f7ab43841b11f5:0x6940da54520280fb","PS:1566021","name and street, El Khalifa",""),
("0x14f7ab9c21deb893:0x3039a21c8d4b51f5","PS:1533256 IS:379758","name and the same map id",""),
("0x145979364d743623:0x73674c25b72201d5","PS:1521692 IS:365845","full name and the same map id",""),
("0x1459792734d3a613:0xa78bfa68708d903f","PS:1558880","name and the same map id",""),
("0x14583d7513daedcd:0x9ca0f720d5a2aa4e","PS:1559855 PS:1583739","full name, street and the same map id",""),
("0x145815d853d8dc99:0xfdd384d038dd04b0","IS:330275","name and the same map id",""),
("0x1458470069233233:0x83e1fb409e55a177","PS:1513934","name and 51 El Gesr El Barany",""),
("0x14f645000489e34f:0xc468f3fd9b014f2e","PS:1510325","full name, beside the central hospital",""),
("0x14f66b3669dba3d5:0x553c73ef134818ca","PS:1531118","full name and the same map id",""),
("0x14f66bbd4cd4b98b:0x98f5968b891ccd1a","PS:1513348","full name and the same map id",""),
("0x145843df9703f4a7:0xa5462f10a04479d9","PS:1517202","name, village and the same map id",""),
("0x145843c2d5cc69fd:0xab638702e1dcee1a","PS:1517097","name, village and the same map id",""),
("0x14f7f1a2170f5847:0x9e911306f6886760","PS:1559786","full name and the same map id",""),
("0x14584006e42323e9:0xa4a1f26f4cb7a51c","PS:1500672","name and the same map id",""),
("0x145840073ce103db:0x8590cb9f5fa8bfc0","PS:1500731","name and the same map id",""),
("0x14584006d3394329:0xc400bd888f74d7d","PS:1536220","full name and the same map id",""),
("0x14f7930fe9ed1d3b:0x939e0f7f03d80ba3","PS:1553679","name and the same map id",""),
("0x14f79300296a1ab3:0x47c216c382c6f531","PS:1527918 IS:402903","name and the same map id",""),
("0x14f7ba3ef6459a31:0x3ebd809420d3b33d","PS:1540062","name, village and the same map id",""),
("0x14f7ba3de907a4d5:0xb684867a7226c716","PS:1549142","full name and the same map id",""),
("0x14f99d2f0118521d:0x3895e77a8cf4e7c0","IS:353573","name and the same map id",""),
("0x14f99c5114b5ed2d:0xb97da9614eb74dea","IS:353589","name and the same map id",""),
("0x1458471d8005ab3b:0x5070bc9822a8dbb7","IS:345663","name and the same map id",""),
("0x14583d897b58bde7:0xf4bac5f0f64a1993","IS:463120","full name and the same map id",""),
("0x145815e98a3e3d13:0x94584054c9de0379","IS:333881 PS:1503178","name and street, Abdel Aziz Fahmy",""),
("0x145815eecb2717e5:0xce663d5636c2e977","IS:330269 PS:1547822","name and street, Mohamed Shafik",""),
("0x14f79d617be8ac6b:0x56a260aed114fcb","PS:1565760","full name and the same map id",""),
("0x14f79db3630a143d:0x872f5f79fb609eb4","IS:418936","three names and the same map id",""),
("0x1458578dd3ab64c1:0x8b6a2fc4f66ffab4","IS:403413","full name in 6 October",""),
("0x145857dd54f1b4cb:0xc9ced6ab86ffd8e2","PS:1534895","full name and the same map id",""),
("0x14585654ee19aba5:0x4e20fd4f224b0e20","PS:1531109","name and the same map id",""),
("0x14581092a9163243:0xbc8ddb9db5a9d3f6","PS:1505337","full name and the same map id",""),
("0x1457fd84884d0fef:0x32508de56cd630cb","PS:1579542 IS:335968","name and beside Ghandour hospital",""),
("0x1458409180ac425b:0x28c69d957a26c294","IS:11307","name and 127 Ramses",""),
("0x14584ff3dcd5df59:0x1704e13d95a45186","PS:1518224","both names and the shopping centre",""),
("0x14f9e30204184f8f:0x3e5ed7211e484de7","PS:1542571 IS:401681","full name in New Damietta",""),
("0x144f5b03979050fb:0xffb9fd4eb37911","PS:1554100","its own page says El Bawareek","") ]
Q=[("ChIJqQrAILUL9xQRPbli-Y_aAcM","رضا شاور, بيلا","PS:1547434","full name and the same map id"),
("ChIJL8PobgBDWBQRX2BUuYZzuWU","الامل دكتور محمد فوزي, اوسيم","PS:1532693","full name and the same map id"),
("ChIJpeFTSbgQWBQRJpe1eCJdTYE","غاده محمد, النهضة","PS:1505273 IS:335810","full name and the same map id"),
("ChIJtbu-ZLgQWBQRm1fZf0UGc-A","ممدوح المرشد, النهضة","IS:405873","full name and the same map id"),
("ChIJWeGqKAA_WBQRA2PHD4fFFYo","زمزم, مدينة نصر","PS:1504856","name and the same map id"),
("ChIJffB60_lWWBQRNpqBT3BuhLo","الحينى, اكتوبر","PS:1511565 IS:399229","name, Ali El Din centre, same map id"),
("ChIJH5UjyvlWWBQR-OL39HY2YS0","إبراهيم السباعى, اكتوبر","IS:407165","full name and the same map id"),
("ChIJLeogeAB3WRQRoE5stD4v4IA","مورا, سنورس","PS:1539259","a rare name, beside Garfas"),
("ChIJT4tZKz0FWBQR6-w_27zLxmc","Dr Wells, العبور","PS:1565737","same map id, First District; the other Dr Wells branch is also filed by its owner"),
("ChIJE5zdVQB3WRQRses96OxQz1A","سلوى حسين, سنورس","PS:1542865","full name, beside Garfas")]
book=lambda s:[dict(book={'IS':'ibn_sina','PS':'pharma_overseas'}[c[:2]],code=c[3:]) for c in s.split()]
out=[]
for f,c,why,flag in P:
    if flag=='skip': continue
    m=first.get(f); out.append(dict(listing=(m or {}).get('name',f),fid=f,shops=book(c),proof=why,why=flag,at=m and m['at'],within=(m['m']+40) if m else None,seen=m and m['m']))
    if flag=='town': out[-1]['within']=out[-1]['within'] or 600
for p,n,c,why in Q: out.append(dict(listing=n,placeId=p,shops=book(c),proof=why,why='',at=None,within=None))
json.dump(out,open('pins2.json','w',encoding='utf8'),ensure_ascii=False,indent=1); print(len(out),'pins',sum(len(p['shops']) for p in out),'codes; without a map point',[p['listing'] for p in out if not p['at']][:12])
