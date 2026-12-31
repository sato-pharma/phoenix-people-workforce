/**
 * How Fino looks: his own style sheet and the skeleton he is built in, both inside his shadow root (the owner's
 * drawing of 27 Dec 2026). Square edges, flat colour, whole words. `--foot` lifts him over a phone's bottom bar.
 * The icons are lucide's (ISC licence), the ones the app's menus use.
 */
export const FINO_STYLE = `:host{--ink:#0d1015;--ink2:#383d45;--soft:#575d66;--line:#e2e5ea;--line2:#cfd4db;--hover:#fbfaf8;--acc:#f97316;--press:#c2410c;--accsoft:#fff2e8;--foot:0px;position:fixed;inset:0;z-index:35;pointer-events:none;color:var(--ink);font-family:"Aptos","Segoe UI Variable Text","Segoe UI",Arial,sans-serif;font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased}
:host([hidden]){display:none}
@media print{:host{display:none}}
*{box-sizing:border-box;border-radius:0}
[hidden]{display:none!important}
button,textarea{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0;padding:0;text-align:start}
a{color:var(--press)}
svg.i{width:16px;height:16px;flex:none;display:block}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.app{position:absolute;inset:0;overflow:hidden}
/* the phoenix: no disc and no ring round it, and drawn on a canvas so that every feather can move */
.bird{--s:190px;position:absolute;right:30px;bottom:calc(14px + var(--foot));width:var(--s);height:var(--s);z-index:30;display:block;flex:none;touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;pointer-events:none}
.bird.held{cursor:grabbing}.bird.held::before{inset:0}
/* only the bird can be pressed, never the empty corners round it: what stands under them stays within reach */
.bird::before,.bird::after{content:"";position:absolute;inset:14% 18% 0;pointer-events:auto}
/* and where a leap has taken it, for a moment */
.bird::after{transform:translate(var(--gx,0px),var(--gy,0px))}
.bird:focus-visible{outline:2px solid var(--acc);outline-offset:4px}
.bird .live{position:absolute;inset:0;transform-origin:50% 97%;will-change:transform;pointer-events:none}.bird .live img{width:100%;height:100%;object-fit:contain}
.bird.away .live{visibility:hidden}.bird.star{z-index:95}.bird.small{display:none}
.app.rest>.bird{--s:62px;right:12px;bottom:calc(8px + var(--foot))}
.cake{--s:190px;position:absolute;right:30px;bottom:calc(14px + var(--foot));width:var(--s);height:var(--s);z-index:31;pointer-events:none}.bird.star~.cake{z-index:96}
.cake canvas{position:absolute;left:-95%;top:-70%;width:210%;height:180%}.cake button{position:absolute;left:-28%;width:47%;bottom:-6%;height:62%;pointer-events:auto}
.hello{position:absolute;right:197px;bottom:calc(62px + var(--foot));z-index:30;background:#fff;border:1px solid var(--line2);border-right:3px solid var(--acc);padding:12px 18px;box-shadow:0 8px 24px rgba(13,16,21,.12);max-width:300px;opacity:0;transform:translate(var(--bx,0px),var(--by,0px));transition:opacity .18s;pointer-events:none}
.hello b{display:block;font-size:16px;font-weight:650}.hello span{color:var(--ink2);font-size:14px}
.app.left>.hello{border-right:1px solid var(--line2);border-left:3px solid var(--acc)}
.app.left>.cake canvas{left:-4%}.app.left>.cake button{left:81%}
.hello.on{opacity:1}.hello[dir=rtl] b{font-size:18px;line-height:1.45}.hello[dir=rtl] span{font-size:15px}
#sky{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:90}
/* the box */
.shade{position:absolute;right:24px;bottom:calc(210px + var(--foot));width:min(760px,calc(100% - 48px));z-index:20;pointer-events:auto}
.box{width:100%;background:#fff;border:1px solid var(--line2);box-shadow:0 18px 50px rgba(13,16,21,.24);display:flex;flex-direction:column;max-height:calc(100vh - 226px - var(--foot));animation:rise .22s cubic-bezier(.2,.72,.2,1);transform-origin:100% 100%}
@keyframes rise{from{opacity:0;transform:translateY(18px) scale(.97)}}
.ask{display:flex;align-items:center;gap:12px;min-height:64px;padding:0 20px;border-bottom:2px solid var(--acc);flex:none}
.ask textarea{flex:1;min-width:0;border:0;outline:0;background:none;font-size:18px;line-height:26px;padding:0;margin:17px 0;resize:none;overflow:hidden;display:block}
.ask textarea::placeholder{color:#6b727c}
.clear{width:36px;height:36px;display:grid;place-items:center;color:var(--soft)}.clear svg.i{width:18px;height:18px}
kbd{font:600 11px/1 "Segoe UI",sans-serif;color:var(--soft);border:1px solid var(--line);background:var(--hover);padding:4px 6px}
.scroll{overflow-y:auto;flex:1;min-height:0;position:relative}
.sec{padding:16px 20px 6px;font-size:12px;font-weight:600;color:var(--soft)}
.row{display:flex;width:100%;align-items:center;gap:14px;padding:11px 20px 11px 17px;border-inline-start:3px solid transparent;min-height:46px}
.row svg.i{color:var(--soft);width:18px;height:18px}
.row .t{flex:1;min-width:0;font-weight:600;font-size:15px;line-height:1.35}.row .t small{display:block;font-size:13px;font-weight:400;color:var(--soft)}
.row .w{color:var(--soft);font-size:13px;text-align:end;max-width:42%}
.row.on,.row:hover{background:var(--accsoft);border-inline-start-color:var(--acc)}.row.on svg.i,.row:hover svg.i{color:var(--press)}
mark{background:none;color:var(--press);font-weight:700}
.low{padding:6px 10px 12px}.low .more{color:var(--soft);font-weight:400;padding:10px}.low .tip{display:block;color:var(--soft);font-size:13.5px;padding:10px 10px 0}
.foot{flex:none;border-top:1px solid var(--line);padding:10px 20px;display:flex;gap:16px;align-items:center;color:var(--soft);font-size:12.5px}
.foot .keys{margin-inline-start:auto;display:flex;gap:6px;align-items:center;white-space:nowrap}
.look{padding:40px 24px;font-size:18px;font-weight:600;color:var(--ink2)}
/* an answer */
.ans{padding:24px 24px 20px}
.q{display:flex;align-items:flex-start;gap:24px}.q h2{flex:1;min-width:0}
.save{margin-top:6px;display:flex;gap:8px;align-items:center;color:var(--ink2);font-weight:600;font-size:13px;white-space:nowrap}
.save[aria-pressed=true]{color:var(--press)}.save[aria-pressed=true] svg.i,.row svg.full{--fill:currentColor}.row svg.full{color:var(--press)}
.ans h2{font-size:25px;line-height:1.25;letter-spacing:-.012em;margin:0 0 4px;font-weight:650;text-wrap:balance}
.ans .sub{margin:0;color:var(--ink2);font-size:15px}.ans .meant{margin:10px 0 0;color:var(--soft);font-size:13.5px;line-height:1.6}
table{width:100%;border-collapse:collapse;margin-top:18px;table-layout:fixed}
th{font-size:12.5px;font-weight:600;color:var(--soft);text-align:start;padding:8px 12px;border-bottom:1px solid var(--ink)}
td{padding:11px 12px;border-bottom:1px solid var(--line);vertical-align:top;font-size:14.5px}td a{color:inherit;text-decoration-color:var(--line2);text-underline-offset:3px}td a:hover{color:var(--press)}
.in{display:inline;padding:0;text-align:start;font-weight:600;color:inherit;text-decoration:underline;text-decoration-color:var(--acc);text-underline-offset:4px}.in:hover{color:var(--press)}
td.n,th.n{text-align:end;font-variant-numeric:tabular-nums}td.lead{font-weight:600}table.wd th:first-child{width:32%}
.more{color:var(--press);font-weight:600;font-size:13.5px;padding:10px 10px 0}.others{display:block;padding:18px 20px 10px}
.do{margin-top:18px;border-inline-start:3px solid var(--acc);padding:2px 0;padding-inline-start:16px}.do b{display:block;font-size:14px}.do p{margin:2px 0 0;color:var(--ink2);font-size:15px;max-width:62ch}
.acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
.btn{height:42px;padding:0 18px;font-weight:600;border:1px solid var(--line2);display:inline-flex;align-items:center;gap:10px;background:#fff;color:var(--ink);text-decoration:none}
.btn:hover{border-color:var(--ink)}.btn.p{background:var(--press);border-color:var(--press);color:#fff}.btn.p:hover{background:#a5370a}
.next{border-top:1px solid var(--line);padding:4px 0 10px}
.src{color:var(--soft);font-size:12.5px;margin:16px 0 0}.guide{color:var(--soft);font-size:12px;font-weight:400;line-height:1.5;margin:4px 0 0;max-width:70ch}
.none{padding:28px 24px 8px}.none h2{margin:0;font-size:22px;font-weight:650}.none p{margin:6px 0 0;color:var(--ink2);font-size:15px;max-width:60ch}.none p.who{color:var(--ink);font-size:17px;font-weight:650}.none .keep{margin:14px 0 4px}.none .keep[hidden]{display:none}
[dir=rtl]{font-family:"Segoe UI","Tahoma",Arial,sans-serif}[dir=rtl] .row{padding:11px 17px 11px 20px}[dir=rtl] .ans h2{letter-spacing:0;line-height:1.45}
.cards{display:none}
.steps{margin-top:16px;border-top:1px solid var(--ink);padding-top:6px;line-height:1.55}.steps p{display:flex;gap:12px;margin:0;padding:8px 0}.steps p.n+p.n,.steps p.b+p.n{border-top:1px solid var(--line)}.steps i{flex:none;min-width:22px;font-style:normal;font-weight:650;color:var(--press)}.steps p.b{padding:3px 0;padding-inline-start:34px}.steps p.b i{min-width:10px;color:var(--soft)}.steps .h{display:block;margin-top:12px}
.facts{margin-top:16px;border-top:1px solid var(--ink)}.facts dl{margin:0;display:grid;grid-template-columns:minmax(104px,30%) 1fr}.facts dt,.facts dd{margin:0;padding:11px 0;border-bottom:1px solid var(--line);line-height:1.5}.facts dt{color:var(--soft);font-size:14px;padding-inline-end:16px}.facts dd{font-weight:600}
/* the stars */
.rate{border-top:1px solid var(--line);padding:14px 24px;display:flex;align-items:center;gap:6px 18px;flex-wrap:wrap}
.rate>b{font-size:15px;font-weight:600}.stars{display:flex;margin-inline-start:-6px}
.stars button{width:42px;height:42px;display:grid;place-items:center;color:#8a919b}.stars svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:miter;transition:transform .16s cubic-bezier(.2,.72,.2,1)}
.stars button.lit{color:#b9791a}.stars button.lit svg{fill:#e0a02f}.stars button:hover svg{transform:scale(1.14)}
.rate .say{font-size:15px;color:var(--ink2)}
.sorry{flex-basis:100%;display:grid;grid-template-columns:176px 1fr;gap:0 22px;align-items:center;padding:8px 0 6px}
.sorry .pic{position:relative;aspect-ratio:1/1}.sorry .pic .pup{position:absolute;inset:4% 4% 2%}.sorry h3{margin:0 0 2px;font-size:21px;font-weight:650;line-height:1.3}.sorry p{margin:0 0 12px;color:var(--ink2);font-size:15px}
.why{display:flex;flex-wrap:wrap;gap:8px}.why .btn{height:38px}.why .btn[aria-pressed=true]{border-color:var(--acc);background:#fff3ea;color:var(--press)}
.sorry textarea{display:block;width:100%;margin-top:10px;padding:10px 12px;border:1px solid var(--line2);background:#fff;font-size:15px;line-height:1.45;resize:none}.sorry textarea:focus{outline:2px solid var(--acc);outline-offset:-1px}.sorry textarea::placeholder{color:#6b727c}
.do2{display:flex;gap:8px;margin-top:10px}.do2 .btn{height:40px;min-width:92px;justify-content:center}
/* the morning news stands above the bird */
.news{position:absolute;right:24px;bottom:calc(212px + var(--foot));z-index:20;width:min(470px,calc(100% - 48px));max-height:calc(100vh - 230px - var(--foot));overflow-y:auto;background:#fff;border:1px solid var(--line2);border-top:2px solid var(--acc);box-shadow:0 8px 24px rgba(13,16,21,.12);animation:rise .24s cubic-bezier(.2,.72,.2,1);transform-origin:100% 100%;pointer-events:auto}
.news header{display:flex;align-items:center;gap:4px;padding:8px 8px 8px 20px;border-bottom:1px solid var(--line)}.news[dir=rtl] header{padding:8px 20px 8px 8px}.news h2{flex:1;min-width:0;margin:0;font-size:16px;font-weight:650;line-height:1.35}.news[dir=rtl] h2{font-size:17px}
.news .lg{height:36px;padding:0 10px;font-size:13.5px;font-weight:600;color:var(--press)}
.news .row{padding-block:12px;animation:line .3s both cubic-bezier(.2,.72,.2,1)}.news .row .t small{margin-top:1px;font-size:13.5px}.news .row+.row{border-top:1px solid var(--line)}.news .row .go{opacity:0}.news .row:hover .go,.news .row:focus-visible .go{opacity:1}
@keyframes line{from{opacity:0;transform:translateY(-8px)}}
@media (max-width:720px){
 .bird,.cake{--s:146px}
 .app.rest>.bird{--s:54px}
 .bird.small{--s:44px;display:block;position:relative;left:auto;bottom:auto;right:auto;pointer-events:none}
 .app.open>.bird,.app.open>.cake,.app.open>.news{visibility:hidden}
 :host([data-open]){z-index:50}
 .shade{inset:0;width:auto}.box{max-height:none;height:100%;border:0;box-shadow:none;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
 .ask{padding:0 8px 0 16px;min-height:60px}[dir=rtl] .ask{padding:0 16px 0 8px}.ask textarea{font-size:17px;margin:15px 0}.ask>kbd,.keys{display:none!important}.clear{width:44px;height:44px}
 .row{padding-inline-end:16px;min-height:52px}.row .w{display:none}.row .t{font-size:15.5px}
 .ans{padding:18px 16px}.ans h2{font-size:22px}.q{gap:12px}.save span{display:none}.save{width:40px;height:40px;margin-top:-4px;justify-content:center}.save svg.i{width:20px;height:20px}
 table.big{display:none}.cards{display:block;margin-top:16px;border-top:1px solid var(--ink)}
 .card{border-bottom:1px solid var(--line);padding:12px 0}.card dl{margin:0;display:grid;grid-template-columns:minmax(96px,auto) 1fr;gap:6px 16px}.card dt{color:var(--soft);font-size:13.5px}.card dd{margin:0;font-weight:600;font-size:15px;text-align:end}.card a{color:inherit}.card .in{padding:10px 0;margin:-10px 0;text-align:end}
 .meant .in{padding:10px 0;margin:-10px 0}.acts .btn{flex:1 1 100%;justify-content:center;height:48px;font-size:15px}.more{min-height:44px}
 .news .lg{height:44px}.news .row .go{display:none}
 .rate{padding:14px 16px}.stars button{width:48px;height:48px}.stars svg{width:31px;height:31px}
 .sorry{grid-template-columns:1fr;padding:4px 0 2px}.sorry .pic{width:112px;margin:0 auto}.why .btn{width:100%;height:46px;justify-content:center}.sorry textarea{font-size:16px}.do2 .btn{flex:1;height:48px}
}
.app.calm *{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.box,.news,.news .row{animation:none}}`;

export const FINO_FRAME = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-x" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></symbol>
<symbol id="i-bookmark" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/></symbol>
<symbol id="i-file-spreadsheet" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/></symbol>
<symbol id="i-user-round" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></symbol>
<symbol id="i-map-pin" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></symbol>
<symbol id="i-pill" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7"/><path d="m8.5 8.5 7 7"/></symbol>
<symbol id="i-calendar-days" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M8 13h.01"/><path d="M12 13h.01"/><path d="M16 13h.01"/><path d="M8 17h.01"/><path d="M12 17h.01"/><path d="M16 17h.01"/></symbol>
<symbol id="i-receipt-text" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M13 16H8"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/></symbol>
<symbol id="i-target" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></symbol>
<symbol id="i-arrow-right" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></symbol>
<symbol id="i-arrow-left" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></symbol>
<symbol id="i-inbox" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11"/></symbol>
<symbol id="i-store" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5"/><path d="M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244"/><path d="M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05"/></symbol>
<symbol id="i-house" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></symbol>
<symbol id="i-phone-call" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M13 2a9 9 0 0 1 9 9"/><path d="M13 6a5 5 0 0 1 5 5"/><path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/></symbol>
<symbol id="i-circle-help" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/></symbol>
<symbol id="i-scale" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M12 3v18"/><path d="m19 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1"/><path d="m5 8 3 8a5 5 0 0 1-6 0zV7"/><path d="M7 21h10"/></symbol>
<symbol id="i-stethoscope" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/></symbol>
<symbol id="i-history" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></symbol>
<symbol id="i-tablet-smartphone" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M5 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2h-4.4"/><path d="M7 18h.01"/><rect x="3" y="8" width="8" height="14" rx="2"/></symbol>
<symbol id="i-id-card" viewBox="0 0 24 24" style="fill:var(--fill,none)" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"><path d="M13 19a4 4 0 0 0-8 0"/><path d="M16 10h2"/><path d="M16 14h2"/><circle cx="9" cy="12" r="3"/><rect x="2" y="5" width="20" height="14" rx="2"/></symbol>
</svg>
<div class="app" id="app">
 <div class="shade" id="shade" hidden><section class="box" id="box" role="dialog" aria-label="Ask Fino">
  <div class="ask"><span class="bird small" data-bird aria-hidden="true"></span><textarea id="in" rows="1" maxlength="300" autocomplete="off" spellcheck="false" aria-label="Ask Fino" placeholder="Ask Fino about your work"></textarea><button type="button" class="clear" id="clear" aria-label="Clear or close"><svg class="i"><use href="#i-x"/></svg></button><kbd>Esc</kbd></div>
  <div class="scroll" id="out"></div>
  <div class="foot"><span id="promise"></span><span class="keys"><kbd>↑</kbd><kbd>↓</kbd><span id="kmove"></span><kbd>↵</kbd><span id="kopen"></span></span></div>
 </section></div>
 <section class="news" id="news" hidden></section>
 <div class="hello" id="hi" role="status"><b></b><span></span></div>
 <button type="button" class="bird" id="bird" data-bird aria-label="Ask Fino" aria-expanded="false"></button>
 <div class="cake" id="cake" hidden><canvas></canvas><button type="button" hidden></button></div>
</div>
<canvas id="sky" aria-hidden="true"></canvas>`;
