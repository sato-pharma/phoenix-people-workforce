import { choicesOf, clarify, FINO_PERIODS, periodQuestion, splitAsked } from "@/lib/fino/clarify";
import { customerFinder } from "@/lib/fino/customers";
import { LITTLE, matchScore, normal as norm } from "@/lib/fino/match";
import { noticesToKnow, tellNotices } from "@/lib/fino/notices";
import { NOT_OFFICIAL } from "@/lib/fino/not-official";
import { finoPlace, finoReach, finoSpotAt } from "@/lib/fino/place";
import { finoPointer } from "@/lib/fino/pointer";
import { meantTogether, ownGuesses, withoutNames } from "@/lib/fino/reader";
import { talkOf } from "@/lib/fino/talk";
import { understander } from "@/lib/fino/understand";
import { friendlyFino, specialClock, specialDialogue, specialMemory, specialPick, specialSensitivePath, SPECIAL_TIMING } from "@/lib/fino/special-state";
import { SPECIAL_ACTIONS, SPECIAL_GESTURES, SPECIAL_MOTIONS } from "@/lib/fino/special-motion";

/**
 * Fino, the phoenix who answers from a person's own pages (owner, 27 Dec 2026). His look, his moves and every
 * word he says were drawn with the owner first; this is that drawing, loading only what it needs.
 *
 * Everything he shows comes from the server (`opts.start`, `opts.api`): this file decides no access and works
 * out no figure. What he "understands" is a fixed rule on what is already on the person's screen, and nothing about how
 * a person moves or types is sent anywhere. Where the rule is not sure, and only on the person's Enter, a free AI is asked
 * which of his questions they mean (`workOut`), without the names he knows. A question he has no answer to is kept only
 * when the person presses for it, and the screen says so.
 *
 * It lives in its own shadow root, so no page style reaches him and he reaches no page.
 */
export function startFino(opts) {
  const {
      root,
      start: START,
      api,
      go
    } = opts,
    HOST = root.host;
  const $ = id => root.getElementById(id),
    APP = $("app"),
    inp = $("in"),
    out = $("out"),
    box = $("box"),
    B = $("bird"),
    HI = $("hi");
  // the name is put into his sentences, and some of those are drawn as HTML: no sign of HTML ever stays in it
  const CALL = {
    ar: START.person.call.ar.replace(/[<>&"'`]/g, ""),
    en: START.person.call.en.replace(/[<>&"'`]/g, "")
  };
  let dead = false;
  const leave = new AbortController();
  const on = (target, type, fn, o = {}) => target.addEventListener(type, fn, {
    signal: leave.signal,
    ...(typeof o === "object" ? o : {
      capture: o
    })
  });
  // what he has already said today, on this browser only
  const DAY = "fino.v1." + START.person.key,
    memory = () => {
      try {
        const m = JSON.parse(localStorage.getItem(DAY) || "{}");
        return m.d === START.today ? m : {
          d: START.today,
          said: [],
          rest: m.rest,
          special: m.special
        };
      } catch {
        return {
          d: START.today,
          said: []
        };
      }
    },
    keep = m => {
      try {
        localStorage.setItem(DAY, JSON.stringify(m));
      } catch {/* a browser that keeps nothing: he may repeat himself */}
    };
  const seen = k => memory().said.includes(k),
    once = k => {
      const m = memory();
      if (m.said.includes(k)) return false;
      m.said.push(k);
      keep(m);
      return true;
    };
  let REST = !!memory().rest;
  // Personal dialogue is supplied only by the server. Neither the saved state nor any browser input grants it.
  let special = START.special || null;
  let specialState = special ? specialMemory(memory().special, START.today) : null;
  let specialRunning = false, specialGeneration = 0, specialTimer, specialDeadline = 0, specialLastInput = 0, specialTaps = 0;
  let specialPaused = false, specialHiding = false;
  const specialDue = special ? specialClock() : null;
  const specialDate = special ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }) : null;
  const ic = (n, c = "") => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  })[c]);
  const isAr = s => /[\u0600-\u06ff]/.test(s);
  // {n} is the person's name, {a|b} is how Arabic speaks to a man or to a woman
  const you = t => t.replace(/(يا )?\{n\}/g, m => (m[0] === "{" ? "" : "يا ") + CALL[isAr(t) ? "ar" : "en"]).replace(/يا (?=دكتور)|Dr (?=\S)|(دكتورة?) (?=\S)/g, m => m.trim() + "\u00a0").replace(/\{([^|{}]*)\|([^{}]*)\}/g, (_, m, f) => START.person.female ? f : m);
  const PART = () => {
    const h = new Date().getHours();
    return h < 12 ? {
      ar: "صباح الخير",
      en: "Good morning"
    } : h < 17 ? {
      ar: "مساء الخير",
      en: "Good afternoon"
    } : {
      ar: "مساء الخير",
      en: "Good evening"
    };
  };
  const fit = () => {
    inp.style.height = "auto";
    inp.style.height = inp.scrollHeight + "px";
  };
  let sel = 0,
    cur = null,
    saved = new Set(START.saved);
  const NEWS = START.news.lines,
    DONE = {};
  const Q = Object.fromEntries(START.questions.map(q => [q.id, q]));
  // Who a rep is sent to when there is no answer; nobody for the other seats.
  const CONTACT = START.contact;
  for (const p of START.people) Q["@" + p.id] = {
    hide: 1,
    i: "user-round",
    p: p.page,
    t: p.name,
    ar: p.nameAr || p.name,
    href: p.href
  };
  // «قبل اخر مرة لوائل بكير امتى» names a customer inside the question: found by the name, answered by what is asked.
  const MINE = START.people.filter(p => p.group);
  // How a thing is done: the guides whose page is on this person's own menu.
  const menuPage = h => {
      const at = h.split("?")[0];
      return START.pages.find(p => {
        const page = p.href.split("?")[0];
        return page === at || page !== "/employee-portals" && at.startsWith(page + "/");
      });
    },
    HOW = START.guides.filter(g => !g.href || g.href === "/login" || g.href === "/employee-portals" || !START.pages.length || menuPage(g.href)).map(g => {
      const page = g.href ? menuPage(g.href) : null;
      return {
        ...g,
        p: page ? page.label : ""
      };
    });
  for (const g of HOW) Q[g.id] = {
    ...g,
    hide: 1
  };
  // One decision for the whole box (src/lib/fino/understand.ts), made once for each thing typed.
  let think = null,
    meantFor = null,
    meant = null;
  const mean = q => {
    think ||= understander({
      ...START,
      guides: HOW
    }, MINE.length ? customerFinder(MINE, w => START.questions.some(o => o.id !== "doc" && matchScore(o, w) >= 1)) : null);
    if (q !== meantFor) {
      meantFor = q;
      meant = think(q);
      // A colleague's plan, a product's sales: a question made of the person's own words.
      for (const m of meant.made) Q[m.id] = {
        hide: 1,
        i: m.i,
        p: m.page,
        t: m.en,
        ar: m.ar
      };
    }
    return meant;
  };
  // The customer's card, opened on what was asked: «@customer:<id>.before».
  const about1 = (p, aspect) => {
    const id = "@" + p.id + (aspect && aspect !== "last" ? "." + aspect : "");
    Q[id] ||= Q["@" + p.id];
    return id;
  };
  // «ded~2026-11»: the question about one month or one day. It is not in the list; it is made when it is asked.
  const base = id => splitAsked(id).base,
    about = id => {
      const o = Q[base(id)],
        w = o && !Q[id] && periodQuestion(id, START.today);
      if (w) Q[id] = {
        ...o,
        of: base(id),
        t: w.en,
        ar: w.ar
      };
      return Q[id];
    };
  const fetchAnswer = async id => DONE[id] && Date.now() - DONE[id].got < 240000 ? DONE[id] : DONE[id] = {
    ...(await api.answer(id)),
    got: Date.now()
  };
  // The words the person typed last, sent with the question they lead to.
  let wrote = "";
  const hl = (t, q) => {
    // «ال» and other two-letter pieces would light up inside every other word, and "to" or "in" says nothing.
    const w = q.trim().split(/\s+/).filter(x => (x.length > 2 || /^[a-z0-9]{2}$/i.test(x)) && !LITTLE.has(norm(x)));
    let r = esc(t);
    for (const x of w) {
      const e = x.replace(/[^\p{L}\p{N}]/gu, "").replace(/[اأإآ]/g, "[اأإآ]").replace(/[ةه]/g, "[ةه]").replace(/[يى]/g, "[يى]");
      // An English word lights up from its first letter; an Arabic one may stand behind «ال» or «و».
      if (e) r = r.replace(new RegExp(`${/^[a-z0-9]/i.test(e) ? "\\b" : ""}(${e})(?![^<]*>)`, "ig"), "<mark>$1</mark>");
    }
    return r;
  };
  // What came of asking the free AI about these words, so it is asked once; and until when it is left alone.
  const READ = new Map();
  let away = 0;
  function find(q) {
    const told = READ.get(q.trim()),
      own = mean(q),
      m = !told ? own : told.open ? {
        ...own,
        ask: null,
        good: [told.open],
        who: null
      } : {
        ...own,
        ask: told.offer.length ? told.ask : null,
        good: told.offer,
        guides: [],
        near: own.near.filter(k => k !== told.not),
        who: told.offer.length ? null : own.who
      };
    const n = norm(q);
    const word = t => !!t && (norm(t).split(" ").some(w => w.startsWith(n)) || norm(t).includes(n));
    const theirs = m.who ? m.who.customers : [],
      people = n.length > 1 ? [...theirs, ...START.people.filter(p => !theirs.includes(p) && (word(p.name) || word(p.nameAr)))].slice(0, 8) : [],
      pages = n.length > 1 ? START.pages.filter(p => word(p.label)) : [];
    return {
      ...m,
      // What Enter opens or offers: a question made of the words, one of his own, or a guide.
      hits: [...m.made.map(x => x.id), ...m.good],
      people,
      pages,
      told,
      // He is not sure, and no person and no page goes by these words: Enter asks the free AI what is meant.
      toRead: START.reads && !told && !m.sure && n.length > 2 && !people.length && !pages.length && Date.now() > away
    };
  }
  const row = o => `<button class="row" ${o.href ? `data-href="${esc(o.href)}"` : `data-go="${esc(o.go)}"`}>${ic(o.i, o.full ? "full" : "")}<span class="t">${o.html}${o.small ? `<small>${esc(o.small)}</small>` : ""}</span>${o.w ? `<span class="w">${esc(o.w)}</span>` : ""}</button>`;
  const qrow = (id, q = "") => {
    const o = Q[id],
      ar = isAr(q);
    return row({
      go: id,
      i: o.i,
      html: q ? hl(ar ? o.ar : o.t, q) : esc(o.t),
      w: o.p
    });
  };
  function setDir(ar) {
    requestAnimationFrame(fit);
    box.dir = ar ? "rtl" : "ltr";
    box.lang = ar ? "ar" : "en";
    $("kmove").textContent = ar ? "تنقل" : "move";
    $("kopen").textContent = ar ? "فتح" : "open";
    $("promise").textContent = ar ? "بيعرض بس اللي حسابك يقدر يفتحه." : "Shows only what your account can open.";
  }
  // the questions of the other seats, which only the owner is offered: behind one press, so his own list stays short
  let others = false,
    guides = false;
  const howTo = () => !HOW.length ? "" : guides ? `<div class="sec">How do I…?</div>${HOW.map(g => qrow(g.id)).join("")}` : `<button class="more others" data-guides="1">How do I…? (${HOW.length})</button>`;
  const more = l => !l.length ? "" : others ? `<div class="sec">Questions of the other jobs</div>${l.map(k => qrow(k)).join("")}` : `<button class="more others" data-others="1">Questions of the other jobs (${l.length})</button>`;
  function home() {
    cur = null;
    setDir(false);
    const sv = [...saved].filter(k => Q[k]),
      of = s => START.questions.filter(q => q.section === s && !sv.includes(q.id) && (q.id !== "news" || !NEWS.length)).map(q => q.id),
      part = (t, l) => l.length ? `<div class="sec">${t}</div>${l.map(k => qrow(k)).join("")}` : "",
      // a long list stands under its headings, in the order the headings first come
      jobs = l => [...new Set(l.map(k => Q[k].topic || "Questions for your job"))].map(t => part(t, l.filter(k => (Q[k].topic || "Questions for your job") === t))).join("");
    out.innerHTML = (NEWS.length && Q.news ? part("Today", ["news"]) : "") + (sv.length ? `<div class="sec">Saved by you</div>${sv.map(k => row({
      go: k,
      i: "bookmark",
      full: 1,
      html: esc(Q[k].t),
      w: Q[k].p
    })).join("")}` : "") + jobs(of("job")) + part("About you", of("mine")) + howTo() + more(of("more")) + `<div class="low">${SPOTS[kind()] !== null ? `<button class="more" data-corner="1">Put Fino back in his corner</button>` : `<span class="tip">Hold Fino and move him anywhere.</span>`}<button class="more" data-rest="1">Let Fino rest on this computer</button></div>`;
    if (special && specialState) {
      const mute = document.createElement("button");
      mute.type = "button";
      mute.className = "more";
      mute.dataset.specialMute = "1";
      mute.textContent = specialState.muted ? "Unmute playful scenes" : "Mute playful scenes";
      out.querySelector(".low")?.append(mute);
    }
    pick(0);
  }
  function list(q) {
    cur = null;
    const ar = isAr(q);
    setDir(ar);
    const r = find(q),
      good = r.hits;
    // The first line, so Enter asks; what he makes of it by himself stands under it, one press away.
    if (r.toRead) {
      const own = ownGuesses(r);
      out.innerHTML = you(`<button class="row" data-mean="1">${ic("circle-help")}<span class="t">${ar ? "افهم قصدي" : "Work out what I mean"}<small>${ar ? "لما سؤالك يكمل، {اضغط|اضغطي} هنا أو Enter." : "When your question is complete, press here or Enter."}</small></span></button>${own.length ? `<div class="sec">${ar ? "ولا {تقصد|تقصدي} حاجة من دول؟" : "Or is it one of these?"}</div>` : ""}`) + own.map(id => qrow(id, q)).join("") + '<div style="height:10px"></div>';
      pick(0);
      return;
    }
    if (r.who) {
      customers(r, q, ar);
      return;
    }
    // «مين» alone, or one letter: he asks what it is about, and sends nobody anywhere.
    if (!good.length && !r.people.length && !r.pages.length && r.ask === "what") {
      out.innerHTML = you(`<div class="none"><h2>${ar ? "عن إيه بالظبط يا {n}؟" : "About what, {n}?"}</h2><p>${ar ? "{كمّل|كمّلي} السؤال، أو {اختار|اختاري} من دول:" : "Write a little more, or choose one of these:"}</p></div>`) + START.questions.filter(o => o.section === "job").slice(0, 5).map(o => row({
        go: o.id,
        i: o.i,
        html: esc(ar ? o.ar : o.t),
        w: o.p
      })).join("") + '<div style="height:12px"></div>';
      sel = -1;
      return;
    }
    // «ضيف …», "you can add …": an idea is kept for the owner, and never answered with a figure.
    if (r.idea) {
      out.innerHTML = you(`<div class="none"><h2>${ar ? "دي فكرة يا {n}!" : "That is an idea, {n}!"}</h2><p id="kept">${ar ? "أحفظها لمدير الموارد البشرية؟" : "Shall I keep it for the HR Manager?"}</p>${keepIt(ar, true)}</div>`) + '<div style="height:12px"></div>';
      sel = -1;
      return;
    }
    if (!good.length && !r.people.length && !r.pages.length) {
      out.innerHTML = you(`<div class="none"><h2>${ar ? "لسه مفيش إجابة جاهزة للسؤال ده." : "There is no ready answer for this yet."}</h2>${CONTACT ? `<p class="who">${ar ? `{كلّم|كلّمي} ${esc(CONTACT.ar)}.` : `Please contact ${esc(CONTACT.en)}.`}</p>` : ""}<p id="kept">${ar ? "فينو مش بيخمّن. {احفظ|احفظي} السؤال عشان يتضاف له إجابة." : "Fino does not guess. Keep your question, so an answer can be added."}</p>${keepIt(ar)}${r.near.length ? `<p>${ar ? "دي أقرب أسئلة:" : "These are the closest:"}</p>` : ""}</div>`) + r.near.map(id => qrow(id, ar ? q : "")).join("") + '<div style="height:12px"></div>';
      sel = -1;
      return;
    }
    // Two questions fit almost equally: he asks which, and Enter does not choose for the person.
    // A long question of which he knows a word or two: he says he is not sure, and Enter keeps it for an answer.
    const half = r.ask === "half",
      which = half || r.ask === "which",
      // A list of guides says so, and guides that fit too stand under the questions.
      steps = good.length > 0 && good.every(id => id.startsWith("@how:")),
      guide = l => l.length ? `<div class="sec">${ar ? "إزاي" : "How do I…?"}</div>${l.map(id => qrow(id, q)).join("")}` : "";
    out.innerHTML = (half ? you(`<div class="none"><h2>${ar ? "مش متأكد إني فهمت سؤالك يا {n}." : "I am not sure I understood, {n}."}</h2><p id="kept">${ar ? "{تقصد|تقصدي} حاجة من دول؟ لو لأ، {احفظ|احفظي} السؤال عشان يتضاف له إجابة." : "Is it one of these? If not, keep your question, so an answer can be added."}</p>${keepIt(ar)}${CONTACT ? `<p>${ar ? `ولو {مستعجل|مستعجلة}، {كلّم|كلّمي} ${esc(CONTACT.ar)}.` : `If it cannot wait, please contact ${esc(CONTACT.en)}.`}</p>` : ""}</div>`) : which ? you(`<div class="none"><h2 id="which">${ar ? "{تقصد|تقصدي} أنهي سؤال؟" : "Which one do you mean?"}</h2></div>`) : "") + (!good.length ? "" : which ? good.map(id => qrow(id, q)).join("") + (r.told && !half ? you(`<div class="none"><p id="kept">${ar ? "لو مش دول، {احفظ|احفظي} السؤال عشان يتضاف له إجابة." : "If it is none of these, keep your question, so an answer can be added."}</p>${keepIt(ar, false, "")}</div>`) : "") : steps ? guide(good) : `<div class="sec">${ar ? "إجابات" : "Answers"}</div>${good.map(id => qrow(id, q)).join("")}`) + guide(r.guides) + [["Customers", "عملاء", "stethoscope", r.people.filter(p => p.group)], ["People", "ناس", "user-round", r.people.filter(p => !p.group)]].map(([en, arabic, i, list]) => list.length ? `<div class="sec">${ar ? arabic : en}</div>${list.map(p => row({
      go: "@" + p.id,
      i,
      html: hl(ar && p.nameAr ? p.nameAr : p.name, q),
      small: p.note
    })).join("")}` : "").join("") + (r.pages.length ? `<div class="sec">${ar ? "صفحات" : "Pages"}</div>${r.pages.slice(0, 5).map(p => row({
      href: p.href,
      i: "arrow-right",
      html: hl(p.label, q)
    })).join("")}` : "") + '<div style="height:10px"></div>';
    if (which) sel = -1;else pick(0);
  }
  // The customers a sentence names. One is opened by Enter; several are asked about; a name nobody has is said.
  function customers(r, q, ar) {
    const { aspect, customers: all, match, name } = r.who,
      card = p => row({
        go: p.group ? about1(p, aspect) : "@" + p.id,
        i: p.group ? "stethoscope" : "user-round",
        html: hl(ar && p.nameAr ? p.nameAr : p.name, name),
        small: p.note
      }),
      // Two customers may fit: he asks which. The whole name typed is that one.
      which = match === "sure" && all.length > 1 && norm(all[0].name) !== norm(name),
      left = all.length - r.people.filter(p => p.group).length,
      head = match === "none" ? [ar ? `ملقتش «${name}» على لستتك.` : `I did not find "${name}" on your list.`, ar ? "{اكتب|اكتبي} الاسم زي ما هو على اللستة، أو {احفظ|احفظي} السؤال." : "Type the name as your list has it, or keep your question."] : match === "near" ? [ar ? `ملقتش «${name}» بالظبط. {تقصد|تقصدي} مين؟` : `I did not find exactly "${name}". Who do you mean?`, ""] : which ? [ar ? "{تقصد|تقصدي} أنهي عميل؟" : "Which customer do you mean?", left > 0 ? ar ? `وفيه ${left} كمان. {كمّل|كمّلي} الاسم.` : `And ${left} more. Write more of the name.` : ""] : null;
    out.innerHTML = (head ? you(`<div class="none"><h2${which ? ' id="which"' : ""}>${esc(head[0])}</h2>${head[1] ? `<p${match === "none" ? ' id="kept"' : ""}>${esc(head[1])}</p>` : ""}${match === "none" ? keepIt(ar) : ""}</div>`) : `<div class="sec">${ar ? "عملاء" : "Customers"}</div>`) + r.people.map(card).join("") + (match === "none" && Q.mycu ? qrow("mycu", ar ? q : "") : "") + '<div style="height:10px"></div>';
    if (which || match === "none") sel = -1;else pick(0);
  }
  // Which month, which day: asked back when the words leave it open. What was typed waits for the answer.
  let asking = null;
  function askBack(id, q, ar, typed) {
    cur = null;
    asking = {
      id,
      typed
    };
    setDir(ar);
    out.innerHTML = you(`<div class="none"><h2>${esc(ar ? q.head.ar : q.head.en)}</h2>${q.line ? `<p>${esc(ar ? q.line.ar : q.line.en)}</p>` : ""}</div>`) + q.choices.map(c => row({
      go: c.id,
      i: "calendar-days",
      html: esc(ar ? c.ar : c.en),
      small: c.note && (ar ? c.note.ar : c.note.en)
    })).join("") + '<div style="height:12px"></div>';
    out.scrollTop = 0;
    pick(0);
    feel("curious", 2.4);
    talk(ar ? q.head.ar : q.head.en, "", 3600);
  }
  // The button, or Enter, on a question he cannot answer keeps its words, and says so
  let keptText = "";
  const keepIt = (ar, idea, css = "p") => `<button class="btn ${css} keep" data-keep="1">${ar ? idea ? "{احفظ|احفظي} الفكرة" : "{احفظ|احفظي} السؤال" : idea ? "Keep my idea" : "Keep my question"}</button>`;
  function keepQuestion() {
    const q = inp.value.trim(),
      k = $("kept");
    if (!k || q === keptText) return;
    keptText = q;
    const ar = isAr(q),
      idea = mean(q).idea,
      say = (done, arabic, english) => {
        // Something else is typed by now: that box is not this question's.
        if (!$("kept") || inp.value.trim() !== q) return;
        $("kept").textContent = you(ar ? arabic : english);
        const b = out.querySelector(".keep");
        if (b) b.hidden = done;
      };
    api.missed(q).then(() => say(true, idea ? "الفكرة اتحفظت. شكراً." : "السؤال اتحفظ. شكراً.", idea ? "Your idea is kept. Thank you." : "Your question is kept. Thank you.")).catch(() => {
      keptText = "";
      say(false, idea ? "الفكرة ماتحفظتش. {جرّب|جرّبي} تاني." : "السؤال ماتحفظش. {جرّب|جرّبي} تاني.", idea ? "Your idea was not kept. Please try again." : "Your question was not kept. Please try again.");
    });
  }
  // The question the free AI chose, and the words it chose it for: the answer says so, and one press takes it back.
  let guessed = null;
  async function workOut() {
    const q = inp.value.trim(),
      r = find(q),
      ar = isAr(q),
      no = ++askNo;
    cur = null;
    mood("wait");
    hello(false);
    busy(true);
    out.innerHTML = `<div class="look">${ar ? "ثانية واحدة، بفهم قصدك…" : "One moment, working out what you mean…"}</div>`;
    // Who is asked about says nothing about which question it is: the names stay here, and the one he did not find.
    const names = r.who && r.who.name.split(" ").length < 3 ? [...START.people, {
      name: r.who.name,
      nameAr: ""
    }] : START.people;
    let said = null;
    try {
      said = await Promise.race([api.mean(withoutNames(q, names, [...START.questions, ...HOW]), ownGuesses(r)), new Promise(k => setTimeout(k, 9000, null))]);
    } catch {/* he goes on without it */}
    if (no !== askNo || dead) return;
    busy(false);
    if (inp.value.trim() !== q) return;
    if (!said || !said.read) {
      // Not there, or its day is used up: he does what he did before it, and leaves it alone for a while.
      away = Date.now() + 600000;
      if (r.good.length && !r.ask) press(r.good[0], ar);else list(q);
      return;
    }
    const s = meantTogether(r, Q[said.id] ? said.id : null);
    READ.set(q, s && s.open ? s : {
      // They differ: one of them is nearly always it. It knows none: his own are only a guess.
      ask: Q[said.id] ? "which" : "half",
      offer: s ? s.offer : []
    });
    if (s && s.open) {
      guessed = {
        id: s.open,
        typed: q
      };
      press(s.open, ar);
    } else {
      list(q);
      feel(s ? "curious" : "dunno", 2.4);
      if (s) talk(ar ? "{تقصد|تقصدي} حاجة من دول؟" : "Is it one of these?", "", 3000);else hello(false);
    }
  }
  function notThis() {
    const {
        id,
        typed
      } = guessed,
      own = meantTogether(mean(typed), null);
    READ.set(typed, {
      ask: "half",
      not: id,
      offer: own ? own.offer.filter(k => k !== id) : []
    });
    guessed = null;
    inp.value = wrote = typed;
    fit();
    list(typed);
    keepQuestion();
  }
  // A question is opened: by a press, by Enter, or because the free AI said it is the one that is meant.
  function press(go, ar) {
    let id = go;
    if (!about(id)) return;
    const now = inp.value.trim(),
      typed = asking && asking.id === base(id) && id !== asking.id ? asking.typed : now === wrote ? now : "",
      // A ready question pressed with nothing typed says its own month or day.
      q = id === base(id) ? clarify(id, typed, START.today) : null;
    asking = null;
    if (guessed && guessed.id !== base(id)) guessed = null;
    if (q && q.ask) {
      askBack(id, q.ask, ar, typed);
      return;
    }
    if (q) id = q.id;
    const o = about(id);
    wide = false;
    inp.value = ar ? o.ar : o.t;
    ask(id, ar, typed);
  }
  const link = v => Array.isArray(v) ? v : [v, null];
  // An address is a page, or («ask:») another answer inside the box, about whoever is named
  // («read:») a notice of the bell: its page, or only a tick where it has none
  const place2 = (h, text, name, css = "") => h.startsWith("read:") ? note(h, text) : h.startsWith("ask:") ? `<button class="${css || "in"}" data-ask="${esc(h.slice(4))}" data-name="${esc(name)}">${esc(text)}</button>` : `<a ${css ? `class="${css}" ` : ""}href="${esc(h)}">${esc(text)}</a>`;
  const note = (h, text) => {
    const cut = h.indexOf("|"),
      ids = esc(h.slice(5, cut)),
      to = h.slice(cut + 1);
    return to ? `<a href="${esc(to)}" data-read="${ids}">${esc(text)}</a>` : `<button class="in" data-read="${ids}">${esc(text)}</button>`;
  };
  // A button's English name inside an Arabic step keeps its own direction when it runs over two lines.
  const named = l => esc(l).replace(/«([^«»]*)»/g, "«<bdi>$1</bdi>»");
  const areFacts = cols => cols.length === 2 && !cols[0] && !cols[1];
  function tbl(cols, rows, num = []) {
    const cell = v => {
      const [t, h] = link(v);
      return h ? place2(h, t, t) : esc(t);
    };
    // Facts about one thing: every row is a name and its value, so no heading stands over them.
    if (areFacts(cols)) return `<div class="facts"><dl>${rows.map(([name, value]) => `<dt>${cell(name)}</dt><dd>${cell(value)}</dd>`).join("")}</dl></div>`;
    return `<table class="big ${num.includes(0) ? "" : "wd"}"><thead><tr>${cols.map((c, i) => `<th class="${num.includes(i) ? "n" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${num.includes(i) ? "n" : ""} ${i === 0 && !num.includes(0) ? "lead" : ""}">${cell(c)}</td>`).join("")}</tr>`).join("")}</tbody></table><div class="cards">${rows.map(r => `<div class="card"><dl>${r.map((c, i) => cols[i] ? `<dt>${esc(cols[i])}</dt><dd>${cell(c)}</dd>` : `<dt></dt><dd>${cell(c)}</dd>`).join("")}</dl></div>`).join("")}</div>`;
  }
  // the same question about another month or another day, one press away
  const otherPeriods = (id, ar) => {
    const day = FINO_PERIODS[base(id)]?.kind === "day",
      l = choicesOf(base(id), START.today).filter(c => c.id !== id);
    return l.length ? `<div class="next"><div class="sec">${ar ? day ? "يوم تاني" : "شهر تاني" : day ? "Another day" : "Another month"}</div>${l.map(c => row({
      go: c.id,
      i: "calendar-days",
      html: esc(ar ? c.ar : c.en),
      small: c.note && (ar ? c.note.ar : c.note.en)
    })).join("")}</div>` : "";
  };
  const FEW = 8;
  let wide = false;
  function answer(id, ar = isAr(inp.value)) {
    given = 0;
    const o = Q[id],
      X = DONE[id];
    if (!X) return;
    const A = X[ar ? "ar" : "en"],
      short = A.rows.length > FEW && !areFacts(A.cols),
      rows = wide || !short ? A.rows : A.rows.slice(0, FEW);
    cur = id;
    setDir(ar);
    const sv = saved.has(base(id));
    out.innerHTML = you(`<div class="ans"><div class="q"><h2>${esc(A.h)}</h2>${o.hide ? "" : `<button class="save" id="save" aria-pressed="${sv}" aria-label="${ar ? sv ? "محفوظ" : "احفظ السؤال" : sv ? "Saved" : "Save this question"}">${ic("bookmark")}<span>${ar ? sv ? "محفوظ" : "{احفظ|احفظي} السؤال" : sv ? "Saved" : "Save this question"}</span></button>`}</div>${A.s ? `<p class="sub">${esc(A.s)}</p>` : ""}${guessed && guessed.id === base(id) ? `<p class="meant">${ar ? "ده اللي فهمته من" : "This is what I understood from"} «<bdi>${esc(guessed.typed)}</bdi>». <button class="in" data-notthis="1">${ar ? "مش ده قصدي، {احفظ|احفظي} سؤالي" : "Not what I meant, keep my question"}</button></p>` : ""}${A.steps ? `<div class="steps">${A.steps.map(([m, l]) => m === "h" ? `<b class="h">${named(l)}</b>` : `<p class="${/\d/.test(m) ? "n" : m ? "b" : ""}">${m ? `<i>${m}</i>` : ""}<span>${named(l)}</span></p>`).join("")}</div>` : ""}${rows.length ? tbl(A.cols, rows, X.num) : ""}${short ? `<button class="more" id="allrows">${wide ? ar ? "اعرض أول " + FEW + " بس" : "Show the first " + FEW : ar ? "اعرض الـ " + A.rows.length + " كلهم" : "Show all " + A.rows.length}</button>` : ""}${A.d ? `<div class="do"><b>${esc(A.d[0])}</b><p>${esc(A.d[1])}</p></div>` : ""}${X.actions.length ? `<div class="acts">${X.actions.map((b, i) => place2(b.href, ar ? b.ar : b.en, /~\d{4}-\d\d-\d\d$|@weak:/.test(b.href) ? ar ? b.ar : b.en : ar ? o.ar : o.t, `btn ${i ? "" : "p"}`)).join("")}</div>` : ""}<p class="src">${esc(ar ? X.source.ar : X.source.en)}</p><p class="guide">${ar ? NOT_OFFICIAL.ar : NOT_OFFICIAL.en}</p></div>${o.hide ? "" : rateRow(ar)}${otherPeriods(id, ar)}${X.next.length ? `<div class="next"><div class="sec">${ar ? "{اسأل|اسألي} كمان" : "Ask next"}</div>${X.next.filter(k => Q[k]).map(k => row({
      go: k,
      i: Q[k].i,
      html: esc(ar ? Q[k].ar : Q[k].t)
    })).join("")}</div>` : ""}`);
    out.scrollTop = 0;
    sel = -1;
  }
  const rowsNow = () => [...out.querySelectorAll(".row")];
  function pick(i) {
    const r = rowsNow();
    if (!r.length) return;
    sel = (i + r.length) % r.length;
    r.forEach((x, n) => x.classList.toggle("on", n === sel));
    r[sel].scrollIntoView({
      block: "nearest"
    });
  }
  function open(yes = true) {
    stopSpecial();
    $("shade").hidden = !yes;
    APP.classList.toggle("open", yes);
    // On a phone the box is the whole screen, so it comes over the page's own bar and "+" while it is open.
    HOST.toggleAttribute("data-open", yes);
    B.setAttribute("aria-expanded", yes);
    if (acting()) G.show = G.walk = null;
    hello(false);
    if (yes) shutNews();else askNo++;
    mood("wait");
    if (yes) {
      feel("smile", 1.1);
      // Closed while he was still looking: nothing is on its way any more.
      if (out.querySelector(".look")) {
        busy(false);
        if (inp.value.trim()) list(inp.value);else home();
      }
      home0();
      // Measured while the box was shut, the line is 0px high and hides its own hint.
      fit();
      inp.focus({
        preventScroll: true
      });
    }
  }
  const home0 = () => {
    if (!out.innerHTML) home();
  };
  inp.oninput = () => {
    inp.value = inp.value.replace(/\n/g, "");
    askNo++;
    busy(false);
    wide = false;
    // New words are a new question: what he had asked back is over.
    asking = guessed = null;
    if (inp.value.trim()) {
      inp.dir = "auto";
      list(inp.value);
    } else home();
    fit();
  };
  $("clear").onclick = () => {
    if (!inp.value && !cur) {
      open(false);
      B.focus({
        preventScroll: true
      });
      return;
    }
    inp.value = "";
    home();
    inp.focus();
    mood("wait");
  };
  out.onclick = e => {
    const a = e.target.closest("a[href]");
    if (a) {
      if (a.dataset.read) read(a.dataset.read);
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      leaveTo(a.getAttribute("href"));
      return;
    }
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset,
      ar = box.dir === "rtl";
    if (d.href) leaveTo(d.href);else if (d.read) {
      read(d.read);
      t.disabled = true;
    } else if (d.ask) {
      const known = d.ask.startsWith("@how:") && Q[d.ask];
      if (!known) Q[d.ask] = {
        hide: 1,
        i: "user-round",
        t: d.name,
        ar: d.name
      };
      wide = false;
      inp.value = known ? ar ? known.ar : known.t : d.name;
      fit();
      ask(d.ask, ar);
    } else if (d.go) press(d.go, ar);else if (d.mean) workOut();else if (d.notthis) notThis();else if (d.star) rate(+d.star);else if (d.why) pickWhy(t);else if (d.send) told();else if (d.skip) skipWhy();else if (d.others) {
      others = true;
      home();
    } else if (d.keep) {
      keepQuestion();
    } else if (d.guides) {
      guides = true;
      home();
    } else if (d.specialMute && specialState) {
      stopSpecial();
      specialState.muted = !specialState.muted;
      keepSpecial();
      home();
    } else if (d.rest) rest(true);else if (d.corner) corner();else if (t.id === "save") {
      const it = base(cur);
      if (saved.has(it)) saved.delete(it);else saved.add(it);
      t.setAttribute("aria-pressed", saved.has(it));
      t.querySelector("span").textContent = you(ar ? saved.has(it) ? "محفوظ" : "{احفظ|احفظي} السؤال" : saved.has(it) ? "Saved" : "Save this question");
      api.save([...saved]).catch(() => {});
    } else if (t.id === "allrows") {
      wide = !wide;
      answer(cur, ar);
    }
  };
  const leaveTo = href => {
    open(false);
    go(href);
  };
  APP.addEventListener("keydown", e => {
    if (e.key === "Escape" && !shut()) {
      e.preventDefault();
      if (cur || inp.value) {
        inp.value = "";
        home();
      } else {
        open(false);
        B.focus({
          preventScroll: true
        });
      }
    } else if (shut()) return;else if (e.key === "ArrowDown") {
      e.preventDefault();
      pick(sel + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      pick(sel - 1);
    } else if (e.key === "Enter" && root.activeElement === inp) {
      e.preventDefault();
      const r = rowsNow();
      if ($("which") && sel < 0) {
        feel("curious", 1.6);
        pick(0);
      } else if ($("kept") && sel < 0) keepQuestion();else r[Math.max(sel, 0)]?.click();
    }
  });
  // a rating never stands in anybody's way: a lost one is only a lost one
  let sent = Promise.resolve();
  const send = v => {
    sent = sent.then(() => api.rate(v)).catch(() => {});
  };
  // he may be sent to rest: he sleeps, small, in his corner, until he is pressed
  function rest(yes) {
    stopSpecial();
    REST = yes;
    const m = memory();
    m.rest = yes;
    keep(m);
    if (yes) open(false);
    APP.classList.toggle("rest", yes);
    place();
    G.x = 0;
    G.y = 0;
    G.hop = null;
    G.show = null;
    G.act = null;
    G.tease = 0;
    G.offer = null;
    if (!yes) {
      G.quiet = 0;
      feel("wake", 1.7);
      hop(0, 0, {
        arc: 44,
        d: .42
      });
      setTimeout(() => {
        if (shut() && !dead) {
          hello(true);
          setTimeout(() => {
            if (!G.tease && !G.offer) hello(false);
          }, 4200);
        }
      }, 1250);
    }
  }
  // ── he is alive: his own pieces, moved apart from each other, and his own faces played as a film ──
  const calm = opts.calm ?? matchMedia("(prefers-reduced-motion:reduce)").matches,
    phone = () => innerWidth <= 720,
    art = n => `${opts.art}/${n}.webp`;
  if (calm) APP.classList.add("calm");
  const cl = (x, a, b) => Math.max(a, Math.min(b, x)),
    rn = (a, b) => a + Math.random() * (b - a),
    lerp = (a, b, k) => a + (b - a) * k;
  const VS = `attribute vec2 a;uniform vec2 S,O,R2,lag,view;uniform vec4 M;uniform float kind,t,amp,yaw,pitch,fan,bend,br,zoom,mir,wl,wr;varying vec2 v;
void main(){vec2 p=a*S;v=vec2(mir>.5?1.-a.x:a.x,a.y);
if(kind<.5){float up=1.-smoothstep(110.,300.,p.y),sd=smoothstep(95.,190.,abs(p.x-220.))*(1.-smoothstep(330.,430.,p.y)),c=max(up,sd*.6),tip=1.-smoothstep(70.,190.,p.y);
 p+=c*(vec2(sin(t*2.2+p.y*.03)*6.,sin(t*2.9+p.x*.026)*5.)*amp+lag)+tip*vec2(sin(t*9.+p.y*.09)*2.6,sin(t*11.+p.x*.07)*2.4)*amp+up*fan*vec2((p.x-220.)*.16,-30.);
 vec2 q=(p-vec2(220.,275.))/vec2(170.,170.);float d=max(0.,1.-dot(q,q));p+=vec2(yaw*20.*d-yaw*7.*up,pitch*16.*d);
 float h=1.-smoothstep(330.,470.,p.y),an=bend*h;vec2 o=vec2(220.,430.);p=o+mat2(cos(an),sin(an),-sin(an),cos(an))*(p-o);
}else{float wy=1.-smoothstep(222.,262.,p.y),a1=smoothstep(244.,280.,p.x)*wy*wr,a2=(1.-smoothstep(120.,156.,p.x))*wy*wl;
 vec2 q=p-vec2(252.,170.);p=vec2(252.,170.)+mat2(cos(a1),sin(a1),-sin(a1),cos(a1))*q;q=p-vec2(148.,170.);p=vec2(148.,170.)+mat2(cos(a2),sin(a2),-sin(a2),cos(a2))*q;
 float tl=smoothstep(236.,300.,p.x)*smoothstep(236.,262.,p.y);p+=tl*vec2(sin(t*1.3)*2.6,sin(t*1.7+p.x*.03)*5.)*amp;
 float up=1.-smoothstep(130.,312.,p.y);p.y-=br*1.7*up*step(.01,amp);p.x+=(p.x-200.)*.012*br*(1.-abs(up*2.-1.))*step(.01,amp)+lag.x*.2*up*up;}
vec2 w=mat2(M.x,M.y,M.z,M.w)*p+R2;w=(w-view)*zoom;gl_Position=vec4(w.x,-w.y,0.,1.);}`,
    FS = `precision highp float;varying vec2 v;uniform sampler2D A,B,C;uniform vec2 S,gz;uniform float kind,k,l1,l2,front,al,legs,mir,drop;uniform vec4 E1;
vec4 F(vec2 p){return mix(texture2D(A,p/S,-.6),texture2D(B,p/S,-.6),k);}
vec4 lid(vec4 c,vec2 p,vec2 e,float q,float s){vec2 n=(p-e)/vec2(27.,21.);float r=length(n);if(r>1.2||q<.02)return c;float a=1.-smoothstep(.9,1.18,r);
 if(front>.5){vec2 f=p+vec2(12.,14.);vec4 z=texture2D(C,f/S,-.6);float w=1.-smoothstep(.95,1.3,length((p-e)/vec2(38.,27.)));return mix(c,z,w*q);}
 float y=-1.2+1.75*q+.3*n.x*n.x*(1.-2.*q);vec4 u=F(e+vec2(s*-4.,-34.)+(p-e)*vec2(.9,.45));u.rgb*=vec3(.97,.9,.82);c=mix(c,u,smoothstep(.1,-.1,n.y-y)*a);
 vec4 w=F(e+vec2(0.,34.)+(p-e)*vec2(.9,.4));c=mix(c,w,smoothstep(-.1,.1,n.y-y-.06)*a*smoothstep(.75,1.,q));float ln=exp(-pow((n.y-y)/.14,2.));c.rgb=mix(c.rgb,vec3(.2,.09,.05)*c.a,ln*a*.85*(1.-smoothstep(.8,1.05,abs(n.x))));return c;}
void main(){vec4 c;if(kind<.5){vec2 p=v*S;c=F(p);c=lid(c,p,E1.xy,l1,1.);c=lid(c,p,E1.zw,l2,-1.);vec2 z=(p-vec2(222.,286.+drop))/vec2(167.,104.);float ed=(p.y>286.+drop?length(z):abs(z.x)*.9)+.035*sin(p.x*.16+p.y*.05)+.02*sin(p.x*.37);c*=1.-legs*smoothstep(.94,1.03,ed);}else c=texture2D(A,v,-.6);gl_FragColor=c*al;}`;
  // where both eyes are in each drawing, so that he can blink in every direction
  const EYES = {
      ul: [174, 225, 240, 260],
      u: [177, 222, 265, 222],
      ur: [233, 237, 314, 215],
      l: [108, 278, 172, 282],
      c: [181, 275, 268, 277],
      r: [261, 272, 335, 267],
      dl: [132, 330, 208, 333],
      d: [184, 345, 271, 345],
      dr: [239, 324, 312, 335],
      got: [183, 295, 265, 295],
      proud: [188, 259, 272, 259],
      care: [175, 325, 256, 317],
      sad: [190, 322, 268, 320],
      curious: [0, 0, 0, 0],
      shut: [0, 0, 0, 0],
      tease: [0, 0, 0, 0],
      laugh: [0, 0, 0, 0],
      dizzy: [0, 0, 0, 0]
    },
    DIR = [["ul", "u", "ur"], ["l", "c0", "r"], ["rd1", "rd2", "rd3"]];
  // his body drawings: where the head stands (middle, top), whole drawing or not, how far he reaches left and right
  const BODY = {
      "gr1": [207.2, 55.0, 0, 67, 96],
      "gr2": [200.7, 57.0, 0, 137, 89],
      "gr3": [197.3, 55.0, 0, 66, 140],
      "gr4": [201.3, 67.0, 1, 62, 100],
      "pl": [212.7, 60.5, 0, 156, 90],
      "pr": [206.3, 60.5, 0, 61, 164],
      "pu": [223.7, 68.5, 0, 118, 89],
      "pd": [206.8, 68.5, 1, 80, 120],
      "th": [203.7, 61.0, 0, 130, 73],
      "cp": [200.2, 61.0, 1, 89, 83],
      "ta": [199.2, 62.0, 0, 146, 133],
      "sh": [224.2, 67.0, 0, 120, 125],
      "hd": [199.7, 62.5, 1, 72, 90],
      "pk": [202.2, 61.5, 1, 79, 92],
      "bl": [205.3, 60.5, 1, 78, 96],
      "hg": [200.8, 58.5, 0, 129, 132],
      "j1": [200, 60, 1, 83, 101],
      "j2": [200, 60, 1, 114, 113],
      "j3": [200, 60, 1, 138, 117],
      "j4": [200, 60, 1, 111, 104],
      "tr": [200, 60, 1, 134, 57],
      "sd": [200, 60, 1, 151, 63],
      "bk": [200, 60, 1, 45, 135],
      "tl": [200, 60, 1, 58, 138],
      "rp": [200, 60, 1, 83, 109],
      "mg": [200, 60, 1, 94, 100],
      "wr": [200, 60, 1, 92, 104],
      "st": [200, 60, 1, 99, 118],
      "cal": [200, 60, 1, 89, 117],
      "coin": [200, 60, 1, 137, 82],
      "tgt": [200, 60, 1, 92, 179],
      "pin": [200, 60, 1, 105, 130],
      "hol": [200, 60, 1, 114, 87],
      "med": [200, 60, 1, 131, 112],
      "lan": [200, 60, 1, 101, 117],
      "peek": [200, 60, 1, 15, 112],
      "hang": [200, 60, 1, 119, 121],
      "fall": [200, 60, 1, 135, 140],
      "sit": [200, 60, 1, 117, 114],
      "q1": [200, 60, 1, 108, 146],
      "q2": [200, 60, 1, 118, 134],
      "q3": [200, 60, 1, 121, 121],
      "q4": [200, 60, 1, 118, 126],
      "q5": [200, 60, 1, 143, 94],
      "q6": [200, 60, 1, 146, 109],
      "q7": [200, 60, 1, 111, 79],
      "q8": [200, 60, 1, 114, 100],
      "q9": [200, 60, 1, 129, 117],
      "q10": [200, 60, 1, 128, 108],
      "q11": [200, 60, 1, 123, 95],
      "q12": [200, 60, 1, 120, 125],
      "q13": [200, 60, 1, 132, 86],
      "q14": [200, 60, 1, 130, 114],
      "q15": [200, 60, 1, 132, 123],
      "q16": [200, 60, 1, 124, 113],
      // d: carried, falling, on the ground, offended. e: thrown, put down gently, scolding, friends again
      "d1": [200, 60, 1, 65, 58],
      "d2": [200, 60, 1, 97, 133],
      "d3": [200, 60, 1, 141, 95],
      "d4": [200, 60, 1, 78, 73],
      "d5": [200, 60, 1, 80, 76],
      "d6": [200, 60, 1, 130, 135],
      "d7": [200, 60, 1, 105, 102],
      "d8": [200, 60, 1, 129, 128],
      "d9": [200, 60, 1, 133, 132],
      "d10": [200, 60, 1, 123, 148],
      "d11": [200, 60, 1, 128, 142],
      "d12": [200, 60, 1, 111, 127],
      "d13": [200, 60, 1, 136, 127],
      "d14": [200, 60, 1, 133, 124],
      "d15": [200, 60, 1, 111, 84],
      "d16": [200, 60, 1, 124, 120],
      "e1": [200, 60, 1, 138, 135],
      "e2": [200, 60, 1, 98, 95],
      "e3": [200, 60, 1, 114, 109],
      "e4": [200, 60, 1, 74, 109],
      "e5": [200, 60, 1, 114, 134],
      "e6": [200, 60, 1, 114, 97],
      "e7": [200, 60, 1, 116, 131],
      "e8": [200, 60, 1, 121, 104],
      "e9": [200, 60, 1, 108, 137],
      "e10": [200, 60, 1, 114, 120],
      "e11": [200, 60, 1, 108, 96],
      "e12": [200, 60, 1, 120, 156],
      "e13": [200, 60, 1, 104, 124],
      "e14": [200, 60, 1, 116, 97],
      "e15": [200, 60, 1, 109, 151],
      "e16": [200, 60, 1, 134, 154]
    },
    STILL = {
      q1: 1,
      q2: 1,
      q3: 1,
      q4: 1,
      q14: 1,
      q15: 1,
      q16: 1,
      cal: 1,
      tgt: 1,
      pin: 1,
      hol: 1,
      lan: 1,
      st: 1,
      peek: 1,
      rp: .0,
      fall: 1
    },
    DROP = {
      sl3: 62,
      sl4: 62,
      sd3: 26,
      sd4: 32,
      so2: 28,
      sy3: 44,
      ca3: 10,
      pr4: 12,
      ht1: 18,
      cl1: 42,
      d: 20,
      dl: 16,
      dr: 14,
      to2: 6,
      sad: 30,
      care: 16
    };
  // the party hat: where it sits on a head (from the middle of the head and the top of it), its hinge in the picture, its size and its lean
  const HAT = {
    x: 4,
    y: 24,
    ox: 96,
    oy: 276,
    z: .3,
    r: .1
  };
  const GLR = (() => {
    const c = document.createElement("canvas"),
      g = c.getContext("webgl2", {
        premultipliedAlpha: true,
        antialias: true,
        preserveDrawingBuffer: true
      });
    if (!g) return null;
    const sh = (k, s) => {
        const x = g.createShader(k);
        g.shaderSource(x, s);
        g.compileShader(x);
        if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x));
        return x;
      },
      P = g.createProgram();
    g.attachShader(P, sh(g.VERTEX_SHADER, VS));
    g.attachShader(P, sh(g.FRAGMENT_SHADER, FS));
    g.linkProgram(P);
    g.useProgram(P);
    const N = 30,
      q = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = x / N,
        b = y / N,
        e = (x + 1) / N,
        d = (y + 1) / N;
      q.push(a, b, e, b, a, d, a, d, e, b, e, d);
    }
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array(q), g.STATIC_DRAW);
    const l = g.getAttribLocation(P, "a");
    g.enableVertexAttribArray(l);
    g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    const U = {},
      u = n => n in U ? U[n] : U[n] = g.getUniformLocation(P, n),
      T = {},
      Z = {};
    ["A", "B", "C"].forEach((n, i) => g.uniform1i(u(n), i));
    const set = o => {
        for (const n in o) {
          const x = o[n],
            w = u(n);
          if (w) Array.isArray(x) ? x.length === 2 ? g.uniform2f(w, ...x) : g.uniform4f(w, ...x) : g.uniform1f(w, x);
        }
      },
      tex = (i, n) => {
        g.activeTexture(g.TEXTURE0 + i);
        g.bindTexture(g.TEXTURE_2D, T[n] || (/^[bn]_/.test(n) ? T.n_gr1 : T.c0));
      };
    // the graphics card holds KEEP drawings at most. The one used longest ago leaves first; the browser still has its file
    const KEEP = 72,
      used = {},
      busy = {},
      file = n => (/^([bn]_|hat$)/.test(n) ? "p-" : "h-") + n;
    let turn = 0,
      LF = "c0";
    const get = n => busy[n] || (busy[n] = T[n] ? Promise.resolve(true) : new Promise(ok => {
      const i = new Image();
      i.onload = () => {
        if (dead) return ok(false);
        const x = g.createTexture();
        g.activeTexture(g.TEXTURE5);
        g.bindTexture(g.TEXTURE_2D, x);
        g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, i);
        g.generateMipmap(g.TEXTURE_2D);
        for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, a, b);
        T[n] = x;
        Z[n] = [i.width, i.height];
        used[n] = ++turn;
        delete busy[n];
        const all = Object.keys(T);
        if (all.length > KEEP) {
          const old = all.filter(k => !/^(c0|shut|n_gr1)$/.test(k)).sort((a, b) => used[a] - used[b])[0];
          g.deleteTexture(T[old]);
          delete T[old];
        }
        ok(true);
      };
      i.onerror = () => {
        setTimeout(() => delete busy[n], 15000);
        ok(false);
      };
      i.src = art(file(n));
    }));
    const body = n => {
        const b = n.replace("~", ""),
          k = ((BODY[b] || BODY.gr1)[2] ? "b_" : "n_") + b;
        if (T[k]) {
          used[k] = ++turn;
          return n;
        }
        get(k);
        return "gr1";
      },
      face0 = n => {
        if (T[n]) {
          used[n] = ++turn;
          return LF = n;
        }
        get(n);
        return T[LF] ? LF : "c0";
      };
    const ready = Promise.all(["c0", "shut", "n_gr1"].map(get));
    const O = {
      c,
      ok: false,
      ready,
      get,
      need: l => l.forEach(n => {
        if (!T[n]) get(n);
      }),
      needBody: l => l.forEach(body),
      hat: () => get("hat")
    };
    ready.then(a => {
      O.ok = a.every(Boolean);
      if (!O.ok) plain();
    });
    c.addEventListener("webglcontextlost", () => {
      O.ok = false;
      plain();
    });
    // one piece: its hinge (piece dots) is laid on a place of the bird (0 to 1000), then turned and sized
    const piece = (n, kind, ox, oy, wx, wy, sc, rot, o = {}) => {
      const cs = Math.cos(rot) * sc,
        sn = Math.sin(rot) * sc,
        sx = o.sx || 1,
        M = [cs * sx, sn * sx, -sn, cs];
      tex(0, n);
      set({
        S: Z[n] || [400, 380],
        O: [ox, oy],
        kind,
        M,
        R2: [wx - (M[0] * ox + M[2] * oy), wy - (M[1] * ox + M[3] * oy)],
        al: 1,
        k: 0,
        mir: 0,
        ...o
      });
      g.drawArrays(g.TRIANGLES, 0, N * N * 6);
    };
    O.draw = (z, V0, mode, pad) => {
      const V = {
        ...V0,
        b1: body(V0.b1),
        b2: body(V0.b2),
        f1: face0(V0.f1),
        f2: face0(V0.f2)
      };
      if (V.hat && !T.hat) {
        get("hat");
        V.hat = 0;
      }
      if (c.width < z || c.height < z) {
        c.width = Math.max(c.width, z);
        c.height = Math.max(c.height, z);
      }
      g.viewport(0, 0, z, z);
      g.enable(g.SCISSOR_TEST);
      g.scissor(0, 0, z, z);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      const head = mode === "head";
      set({
        t: V.t,
        amp: V.amp,
        lag: [V.lx, V.ly],
        br: V.br,
        wl: V.wl || 0,
        wr: V.wr || 0,
        view: head ? [220, 318] : [200, 181],
        zoom: (head ? 1 / 215 : 1 / 145) / (1 + pad),
        legs: 0,
        drop: 0
      });
      const face = (hx, hy, hs, al, on) => {
        const a = EYES[V.f2] || [0, 0, 0, 0],
          e = a[0] ? a : EYES.c;
        tex(1, V.f2);
        tex(2, "shut");
        piece(V.f1, 0, on ? 222 : 220, on ? 391 : 508, hx, hy, hs, 0, {
          al,
          k: V.k,
          yaw: V.yaw,
          pitch: V.pitch,
          bend: V.tilt,
          fan: V.fan,
          l1: a[0] ? V.l1 : 0,
          l2: a[0] ? V.l2 : 0,
          front: 0,
          S: [440, 520],
          E1: e,
          gz: [0, 0],
          mir: V.mir || 0,
          legs: on ? 1 : 0,
          drop: lerp(DROP[V.f1] || 0, DROP[V.f2] || 0, V.k) * 1.333
        });
      };
      if (head) face(220, 508 + (V.dip || 0), 1, 1, 0);else {
        const k = V.bk,
          A = [[V.b1, 1 - k * k], [V.b2, 1 - (1 - k) * (1 - k)]];
        let on = 0,
          hx = 0,
          hy = 0;
        for (const [n, al] of A) {
          if (al < .004) continue;
          const m = n.endsWith("~"),
            b = m ? n.slice(0, -1) : n,
            H = BODY[b] || BODY.gr1,
            full = H[2];
          piece((full ? "b_" : "n_") + b, 4, 200, 316, 200, 316 + (V.fy || 0), 1, V.lean || 0, {
            sx: m ? -1 : 1,
            al,
            amp: STILL[b] || /^[de]\d/.test(b) ? 0 : V.amp
          });
          if (!full) {
            on += al;
            hx += al * (m ? 400 - H[0] : H[0]);
            hy += al * H[1];
          }
        }
        if (on > .004) face(hx / on, hy / on + 135 + (V.dip || 0) * .22 - V.br * 1.2 + (V.fy || 0), .48, Math.min(1, on), 1);
        if (on > .004 && V.hat) {
          const tl = V.tilt || 0;
          piece("hat", 4, HAT.ox, HAT.oy, hx / on + HAT.x + tl * 70, hy / on + HAT.y + (V.dip || 0) * .22 - V.br * 1.2 + (V.fy || 0), HAT.z, HAT.r + tl * .8, {
            al: Math.min(1, on) * V.hat,
            amp: 0,
            lag: [0, 0],
            wl: 0,
            wr: 0
          });
        }
      }
      g.disable(g.SCISSOR_TEST);
    };
    return O;
  })();
  class Pup {
    constructor(host, mode = "whole", pad = .3) {
      Object.assign(this, {
        host,
        mode,
        pad
      });
      this.c = document.createElement("canvas");
      this.x = this.c.getContext("2d");
      const m = -pad * 50 + "%";
      this.c.style.cssText = `position:absolute;width:${100 + pad * 100}%;height:${100 + pad * 100}%;left:${m};top:${m};pointer-events:none`;
      host && host.append(this.c);
    }
    draw(V, size) {
      if (!GLR || !GLR.ok) return;
      const w = size || this.host.clientWidth;
      if (!w) return;
      const z = Math.min(1100, Math.round(w * (1 + this.pad) * Math.min(devicePixelRatio || 1, 2.5) * 1.15));
      if (this.c.width !== z) this.c.width = this.c.height = z;
      GLR.draw(z, V, this.mode, this.pad);
      this.x.clearRect(0, 0, z, z);
      this.x.drawImage(GLR.c, 0, GLR.c.height - z, z, z, 0, 0, z, z);
    }
  }
  // no graphics program on this computer: he stands still, and everything he does still works
  function plain() {
    if (dead) return;
    B.firstChild.innerHTML = `<img alt="" src="${art("p-b_gr4")}">`;
  }
  root.querySelectorAll("[data-bird]").forEach(b => {
    b.innerHTML = '<span class="live"></span>';
    b.pup = new Pup(b.firstChild, b.classList.contains("small") ? "head" : "whole");
  });
  const SM = root.querySelector(".bird.small"),
    shut = () => $("shade").hidden;
  if (!GLR) plain();
  // what he feels: which face, how high the wings are, how fast they beat, crest, head tilt
  // short films from his character sheets: face, thousandths of a second
  const FILM = {
      blink: [["b1", 34], ["b2", 34], ["b3", 60], ["b2", 34], ["b1", 34]],
      slow: [["b1", 90], ["b2", 90], ["b3", 260], ["b2", 80], ["b1", 80]],
      winkL: [["wl1", 50], ["wl2", 60], ["wl3", 380], ["wl4", 420]],
      winkR: [["wr1", 50], ["wr2", 60], ["wr3", 380], ["wr4", 420]]
    },
    FRONT = {
      sm1: 1,
      sm2: 1,
      c0: 1,
      el: 1,
      er: 1,
      eu: 1,
      ed: 1
    };
  const MOUTH = [[/[mbpم ب]/i, "tk7"], [/[ouwوُ]/i, "tk5"], [/[eiyىيِ]/i, "tk6"], [/[aاأآعحهةَ]/i, "tk3"], [/[lntdrلنتدرط]/i, "tk8"], [/[fvsزسشصfc]/i, "tk2"]];
  function speak(b, x, wait = .25) {
    if (calm) return;
    const q = [];
    for (const part of [b, x]) {
      if (!part) continue;
      let last = "";
      for (const w of part.split(/\s+/)) {
        let n = 0;
        for (const ch of w) {
          const m = MOUTH.find(m => m[0].test(ch));
          if (!m || m[1] === last || n > 4) continue;
          last = m[1];
          n++;
          q.push([last, n === 1 ? 92 : 76]);
        }
        q.push([Math.random() < .5 ? "tk2" : "tk1", /[.,:!?،؟]$/.test(w) ? 230 : 46]);
        last = "";
      }
      q.push(/[?؟]/.test(part.slice(-2)) ? ["ts4", 620] : /!/.test(part.slice(-2)) ? ["ts2", 420] : ["ts3", 300]);
    }
    G.voice = {
      q,
      i: 0,
      t: 0,
      at: G.clock + wait
    };
  }
  const FEEL = {
    wait: {
      w: .16
    },
    smile: {
      sm: 1,
      w: .24,
      fan: .15,
      ti: .05
    },
    laugh: {
      f: "lf2",
      q: [[["lf1", 130], ["lf2", 200], ["lf3", 430], ["lf2", 170], ["lf3", 380], ["lf4", 620]]],
      loop: 1,
      w: .28,
      fl: .55,
      fan: .2
    },
    got: {
      f: "id4",
      q: [[["id1", 90], ["id3", 130], ["id4", 1e6]]],
      w: .9,
      fan: .25
    },
    proud: {
      f: "pr3",
      q: [[["pr1", 110], ["pr2", 190], ["pr3", 1000], ["pr4", 340]]],
      loop: 2,
      w: .95,
      fl: .8,
      fan: .25
    },
    curious: {
      f: "cu1",
      q: [[["sm1", 70], ["cu1", 1e6]], [["sm1", 70], ["cu2", 1e6]], [["sm1", 70], ["cu4", 1e6]]],
      w: .1
    },
    read: {
      f: "rd2",
      q: [[["rd1", 170], ["rd2", 150], ["rd3", 190], ["rd1", 150], ["rd2", 150], ["rd3", 200]]],
      loop: 3,
      w: -.05
    },
    think: {
      f: "id2",
      q: [[["id1", 420], ["id2", 1e6]], [["db3", 520], ["id2", 1e6]]],
      w: 0
    },
    close: {
      f: "cu3",
      q: [[["id3", 90], ["cu3", 1e6]]],
      w: .2
    },
    suspect: {
      f: "db2",
      q: [[["db1", 300], ["db2", 1e6]]],
      w: .05
    },
    dunno: {
      f: "db4",
      q: [[["id1", 260], ["db3", 420], ["db4", 1e6]]],
      w: .35
    },
    care: {
      f: "ca1",
      q: [[["ca1", 560], ["ca2", 900], ["ca3", 720], ["ca4", 1e6]]],
      w: -.25
    },
    sad: {
      f: "sd3",
      q: [[["sd1", 170], ["sd2", 330], ["sd3", 1700], ["sd4", 2600], ["so2", 900], ["so3", 2400]]],
      loop: 2,
      w: -.85
    },
    puzzled: {
      f: "db1",
      q: [[["id1", 300], ["db1", 700], ["db3", 1e6]]],
      w: .05
    },
    sleep: {
      f: "sl3",
      q: [[["sl1", 900], ["sl2", 1300], ["sl1", 520], ["sl3", 5200], ["sl4", 520], ["sl3", 4300]]],
      loop: 3,
      w: -.6,
      ti: .05
    },
    wow: {
      f: "id3",
      w: 1,
      fan: .4
    },
    shy: {
      f: "sy2",
      q: [[["sy1", 260], ["sy2", 700], ["sy3", 1050], ["sy4", 1e6]]],
      w: -.55,
      ti: .12
    },
    wake: {
      f: "wk1",
      q: [[["wk1", 420], ["wk2", 560], ["wk3", 150], ["wk2", 110], ["wk3", 150], ["wk4", 1e6]]],
      w: .55,
      fan: .2
    },
    sneeze: {
      f: "sn1",
      q: [[["sl1", 260], ["sn1", 900], ["sn2", 620], ["wk1", 240], ["db4", 1e6]]],
      w: .1
    },
    chew: {
      f: "ch1",
      q: [[["ch1", 420], ["rb1", 260], ["ch1", 420], ["rb1", 260], ["ck4", 520], ["sm2", 1e6]]],
      w: .1
    },
    cold: {
      f: "cl1",
      q: [[["cl1", 1e6]]],
      w: -.7
    },
    wind: {
      f: "wd1",
      q: [[["wd1", 1e6]]],
      w: -.2
    },
    turn: {},
    coin: {},
    notes: {},
    rest: {},
    dizzy: {
      f: "dz1",
      q: [[["dz1", 290], ["dz2", 290], ["dz1", 290]]],
      loop: 1,
      w: .2,
      fl: .5
    },
    tease: {
      f: "tease",
      q: [[["to1", 120], ["to2", 1e6]], [["sm2", 70], ["to3", 1e6]], [["sm2", 70], ["to4", 1e6]], [["tease", 1e6]], [["rb1", 190], ["rb2", 130], ["rb3", 190], ["rb2", 110], ["rb3", 210], ["rb4", 1e6]]],
      w: .3,
      ti: -.04
    },
    whistle: {
      f: "wh1",
      q: [[["sm1", 90], ["wh1", 1e6]]],
      w: .05,
      ti: .05
    },
    sing: {
      f: "sg1",
      q: [[["tk5", 220], ["sg1", 420], ["tk3", 200], ["sg1", 520], ["tk5", 260], ["sg1", 480]]],
      loop: 1,
      w: .45,
      fl: .2,
      fan: .15
    },
    secret: {
      f: "sc1",
      q: [[["ts1", 1e6]], [["sc1", 1e6]]],
      w: -.1
    },
    dream: {
      f: "jy4",
      q: [[["sm1", 160], ["jy4", 1e6]]],
      w: .1,
      ti: .05
    },
    cheer: {
      f: "jy3",
      q: [[["sm3", 90], ["jy3", 1e6]], [["sm3", 90], ["jy1", 420], ["jy3", 1e6]], [["jy2", 260], ["sh1", 1e6]]],
      w: .95,
      fl: .5,
      fan: .35
    },
    grin: {
      f: "sm4",
      q: [[["sm1", 80], ["sm2", 110], ["sm3", 120], ["sm4", 1e6]]],
      w: .4,
      fan: .2
    },
    smirkL: {
      f: "ck1",
      q: [[["sm1", 80], ["ck1", 1e6]]],
      w: .12,
      ti: .05
    },
    smirkR: {
      f: "ck2",
      q: [[["sm1", 80], ["ck2", 1e6]]],
      w: .12,
      ti: -.05
    },
    oops: {
      f: "so1",
      q: [[["so1", 1e6]]],
      w: -.3
    },
    sorry: {
      f: "so3",
      q: [[["so3", 2600], ["so2", 620], ["so3", 1900], ["sd4", 1500]]],
      loop: 0
    },
    star1: {
      f: "sd3",
      q: [[["sd1", 220], ["sd2", 420], ["sd3", 1900], ["so2", 900], ["sd4", 1e6]]]
    },
    star2: {
      f: "so1",
      q: [[["so1", 1250], ["so2", 900], ["so3", 1500], ["so4", 1e6]]]
    },
    star3: {
      f: "id2",
      q: [[["id1", 420], ["db1", 520], ["id2", 900], ["db3", 900], ["cu1", 1100], ["cu2", 1e6]]]
    },
    star4: {
      f: "lf2",
      q: [[["jy1", 420], ["lf2", 300], ["lf3", 420], ["jy3", 700], ["wr3", 420], ["sm4", 1e6]]]
    },
    bite: {
      f: "ck3",
      q: [[["ck3", 1e6]]],
      w: -.1
    },
    brave: {
      f: "so4",
      q: [[["so3", 300], ["so4", 1100], ["ca4", 1e6]]],
      w: .35
    },
    sulk: {
      f: "su1",
      q: [[["su1", 1100], ["su2", 750], ["su1", 500], ["su3", 800], ["su4", 1e6]]],
      w: -.35
    },
    yum: {
      f: "ck4",
      q: [[["sm2", 120], ["ck4", 460], ["sm2", 160], ["ck4", 480], ["sm2", 1e6]]],
      w: .2
    }
  };
  const POSE = {
      laugh: [[["bl", 1e6]], [["gr1", 1e6]], [["gr1", 700], ["bl", 1e6]]],
      got: [[["ta", 1e6]]],
      proud: [[["ta", 620], ["hg", 420]]],
      read: [[["wr", 1e6]]],
      think: [[["gr1", 1e6]]],
      suspect: [[["gr1", 1e6]]],
      dunno: [[["gr1", 420], ["sh", 1e6]]],
      puzzled: [[["sh", 1e6]]],
      care: [[["gr1", 1500], ["hg", 1e6]]],
      wow: [[["ta", 1e6]]],
      shy: [[["gr1", 420], ["hd", 1000], ["pk", 1100], ["gr1", 1e6]]],
      wake: [[["ta", 420], ["sh", 560], ["gr1", 1e6]]],
      sneeze: [[["gr1", 1160], ["sh", 620], ["gr1", 1e6]]],
      dizzy: [[["sh", 1e6]]],
      sing: [[["hg", 700], ["ta", 700]]],
      grin: [[["gr1", 220], ["th", 1e6]]],
      brave: [[["gr1", 300], ["th", 1e6]]],
      sulk: [[["bk", 1500], ["gr1", 1e6]]],
      yum: [[["gr1", 1e6]]],
      cheer: [[["cp", 150], ["sh", 120], ["cp", 150], ["sh", 120], ["cp", 150], ["ta", 1e6]], [["ta", 1e6]]],
      turn: [[["tr", 170], ["sd", 190], ["bk", 620], ["tl", 190], ["gr1", 1e6]]],
      coin: [[["coin", 1e6]]],
      notes: [[["wr", 1e6]]],
      rest: [[["sit", 1e6]]],
      oops: [[["sh", 1e6]]],
      star1: [[["gr1", 2500], ["hd", 1300], ["pk", 1000], ["gr1", 1e6]]],
      star2: [[["sh", 1250], ["gr4", 1300], ["gr1", 1e6]]],
      star3: [[["gr1", 620], ["mg", 2100], ["gr1", 1e6]]],
      star4: [[["cp", 150], ["ta", 140], ["cp", 150], ["ta", 140], ["cp", 150], ["ta", 140], ["cp", 150], ["ta", 500], ["th", 1e6]]]
    },
    ROUND = {
      proud: 1,
      sing: 1
    };
  const X = {
    b1: "gr1",
    b2: "gr1",
    bk: 1,
    ext: 67,
    wl: 0,
    wr: 0,
    fl: 0,
    fan: 0,
    yaw: 0,
    pitch: 0,
    tilt: 0,
    amp: 1,
    br: 0,
    lx: 0,
    ly: 0,
    t: 3,
    f1: "c0",
    f2: "c0",
    k: 1,
    mir: 0,
    pop: 0,
    pv: 0,
    wave: 0,
    hold: 0,
    tail: 0
  };
  const G = {
    x: 0,
    y: 0,
    rot: 0,
    sq: 0,
    vs: 0,
    tw: 0,
    busy: false,
    mood: "wait",
    act: null,
    hop: null,
    peck: null,
    wink: 0,
    ws: 1,
    lid: 0,
    shake: 0,
    next: 1.6,
    blink: 2.4,
    look: {
      x: 0,
      y: 0,
      till: 0
    },
    tease: 0,
    still: 0,
    rest: 0,
    clock: 0,
    px: null,
    py: null,
    pt: 0,
    away: 9,
    peek: null,
    hx: 0,
    hy: 0,
    offer: null,
    dizzy: 0,
    quiet: 0,
    turns: [],
    lastA: null,
    spin: 0,
    nod: 0,
    wave: 0,
    ignored: 0,
    eyesTo: null,
    taps: [],
    show: null,
    point: null,
    land: 0,
    pf: null
  };
  let back = 0,
    talkT = 0;
  const mood = (m, ms) => {
    clearTimeout(back);
    if (m !== "wait") G.act = null;
    G.mood = {
      welcome: "smile",
      happy: "proud",
      read: "read",
      blink: "wait"
    }[m] || m;
    if (ms) back = setTimeout(() => mood("wait"), ms);
  };
  const show = (p, d, fy, next) => {
      GLR && GLR.needBody([p.replace("~", "")]);
      G.show = {
        p,
        till: G.clock + d,
        fy: fy || 0,
        next
      };
    },
    // drawings one after another: [name, seconds, what happens as it starts]. Anything else that moves him ends it
    reel = (list, then) => {
      const [[p, d, run], ...rest] = list;
      GLR && GLR.needBody(rest.map(x => x[0].replace("~", "")));
      show(p, d, 0, () => rest.length ? reel(rest, then) : then && then());
      G.rest = 6;
      run && run();
    },
    acting = () => !!(G.show && G.show.next),
    feel = (n, d = 1.2) => {
      if (GLR && FEEL[n] && FEEL[n].q) GLR.need([...new Set(FEEL[n].q.flat().map(x => x[0]))]);
      G.act = {
        n,
        till: G.clock + d
      };
    },
    wink = () => {
      G.wink = .95;
      G.ws = Math.random() < .5 ? 1 : 2;
      G.film = null;
      G.asked = true;
    };
  function say(b, s) {
    G.quiet = 0;
    b = you(b);
    s = s && you(s);
    HI.querySelector("b").textContent = b;
    HI.querySelector("span").textContent = s || "";
    HI.querySelector("span").hidden = !s;
    HI.dir = isAr(b) ? "rtl" : "ltr";
    speak(b, s, G.act && G.act.till > G.clock ? Math.min(.9, G.act.till - G.clock) : .2);
    if (G.show && G.voice) G.voice.at = Math.max(G.voice.at, G.show.till + .05);
  }
  // ── his place. He may be held with the mouse or a finger, carried left and right, and let go. He is always on the ground: let go in the air he falls, and he is hurt about it. This browser remembers where he stands ──
  const PLACE = "fino.place.v1",
    kind = () => phone() ? "phone" : "desk",
    SPOTS = (() => {
      let p = {};
      try {
        p = JSON.parse(localStorage.getItem(PLACE) || "{}");
      } catch {/* he starts in his corner */}
      const ok = x => Number.isFinite(x) ? x : null;
      return {
        desk: ok(p.desk),
        phone: ok(p.phone)
      };
    })();
  let LEFT = false,
    // where he and everything of his stands now; worked out again before he comes in
    P0 = finoPlace({
      foot: 0,
      height: 800,
      phone: false,
      rest: false,
      size: 190,
      width: 1280
    }, null),
    held = null,
    carried = -1e4;
  const screenNow = () => ({
    foot: parseFloat(getComputedStyle(HOST).getPropertyValue("--foot")) || 0,
    height: APP.clientHeight,
    phone: phone(),
    rest: REST,
    size: B.offsetWidth,
    width: APP.clientWidth
  });
  const put = (el, a) => {
    for (const side of ["left", "right"]) el.style[side] = a[side] === undefined ? "auto" : a[side].toFixed(1) + "px";
    el.style.bottom = `calc(${a.bottom.toFixed(1)}px + var(--foot))`;
  };
  function place(spot = SPOTS[kind()]) {
    const v = screenNow();
    if (!v.width || !v.size) return;
    const p = P0 = finoPlace(v, spot),
      side = (LEFT = p.onLeft) ? "0%" : "100%";
    APP.classList.toggle("left", LEFT);
    put(B, p);
    put(CK, p);
    put(HI, p.bubble);
    HI.style.maxWidth = p.bubble.maxWidth.toFixed(0) + "px";
    put(NW, p.news);
    NW.style.width = p.news.width.toFixed(0) + "px";
    NW.style.maxHeight = p.news.maxHeight.toFixed(0) + "px";
    NW.style.transformOrigin = box.style.transformOrigin = side + " 100%";
    if (v.phone) {
      $("shade").removeAttribute("style");
      box.style.maxHeight = "";
    } else {
      put($("shade"), p.box);
      $("shade").style.width = p.box.width.toFixed(0) + "px";
      box.style.maxHeight = p.box.maxHeight.toFixed(0) + "px";
    }
  }
  function settle(spot) {
    SPOTS[kind()] = spot;
    try {
      localStorage.setItem(PLACE, JSON.stringify(SPOTS));
    } catch {/* a browser that keeps nothing: he is back in his corner on the next page */}
    place();
  }
  function corner() {
    const from = P0.left;
    settle(null);
    G.x = from - P0.left;
    home();
    hop(0, 0, {
      arc: 60,
      d: .7,
      spin: 1,
      then: () => feel("grin", 1.2)
    });
  }
  on(window, "resize", () => {
    if (!held) place();
  });
  B.addEventListener("pointerdown", e => {
    if (e.button || flying || BD || MN && MN.busy) return;
    held = {
      id: e.pointerId,
      on: false,
      x: e.clientX,
      y: e.clientY,
      vx: 0,
      vy: 0,
      t: performance.now(),
      turns: [],
      dir: 0
    };
  });
  // taken from where he is drawn now: he may have leapt aside, or still be falling
  function lift() {
    stopSpecial();
    const h = held,
      r = B.getBoundingClientRect();
    h.on = true;
    h.gx = cl(h.x - r.left - G.x, r.width * .2, r.width * .8);
    h.gy = cl(h.y - r.top - G.y, r.height * .16, r.height * .9);
    try {
      B.setPointerCapture(h.id);
    } catch {/* the finger is already up */}
    G.hop = G.peek = G.peck = G.show = G.point = G.offer = G.drop = G.act = G.walk = G.voice = null;
    G.x = G.tw = G.tease = G.wave = G.spin = G.dizzy = 0;
    G.turns = [];
    if (!NW.hidden) {
      shutNews();
      MN = null;
    }
    HI.classList.remove("on");
    B.classList.add("held");
    if (REST) return;
    GLR && GLR.needBody(["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "e1", "e2", "e3", "e4", "e5"]);
    load(["down1", "down2", "down3"]);
    h.since = G.clock;
    if (once("lift")) talk(byLang("على فين يا {n}؟", "Where are we going, {n}?"), "", 2600);
  }
  on(window, "pointermove", e => {
    const h = held;
    if (!h || e.pointerId !== h.id) return;
    if (!h.on) {
      if (Math.hypot(e.clientX - h.x, e.clientY - h.y) < 6) return;
      lift();
    }
    const n = performance.now(),
      dt = Math.max(8, n - h.t),
      dx = e.clientX - h.x;
    h.vx = lerp(h.vx, dx / dt * 1000, .35);
    h.vy = lerp(h.vy, (e.clientY - h.y) / dt * 1000, .35);
    h.t = n;
    h.x = e.clientX;
    h.y = e.clientY;
    const a = APP.getBoundingClientRect();
    place((h.x - a.left - h.gx + B.offsetWidth / 2) / APP.clientWidth);
    G.y = cl(h.y - a.top - h.gy - B.offsetTop, 4 - B.offsetTop, 0);
    // shaken in the air: his head turns
    const s = Math.abs(dx) > 5 ? Math.sign(dx) : 0;
    if (s && h.dir && s !== h.dir) h.turns = [...h.turns.filter(k => G.clock - k < 1.3), G.clock];
    if (s) h.dir = s;
    if (h.turns.length >= 6 && !G.dizzy && !calm && !REST) {
      h.turns = [];
      G.dizzy = 2.4;
      talk(byLang("بالراحة يا {n}، راسي بتلف!", "Slow down, {n}, my head is turning!"), "", 2600);
    }
  });
  // in the hand: he looks up to see who it is, swings and enjoys it, and high up he looks down and is sorry he did
  function inHand() {
    const h = held,
      up = -G.y,
      to = h.vx < -240 ? "d2" : h.vx > 240 ? "d3" : up < 40 ? "e5" : G.dizzy || up > 200 && G.clock - (h.moved || h.since) > .7 ? "d4" : "d1";
    if (Math.abs(h.vx) > 240) h.moved = G.clock;
    if (to !== h.p && G.clock - (h.at || 0) > .17) {
      h.p = to;
      h.at = G.clock;
    }
    return h.p || "d1";
  }
  const release = e => {
    const h = held;
    if (!h || e.pointerId !== h.id) return;
    held = null;
    if (!h.on) return;
    carried = performance.now();
    B.classList.remove("held");
    G.px = null;
    G.rest = 8;
    if (calm) {
      G.y = 0;
      settle(finoSpotAt(screenNow(), P0.left));
      return;
    }
    // a hand that had stopped lets go of him; a hand that was moving throws him
    const still = performance.now() - h.t > 90,
      vx = still ? 0 : cl(h.vx, -1900, 1900),
      high = G.y < -46;
    G.drop = {
      vx,
      vy: still ? 0 : cl(h.vy, -1900, 1500),
      top: G.y,
      hits: 0,
      t: 0,
      thrown: high && Math.abs(vx) > 620 ? Math.sign(vx) : 0,
      // let go high and still, he stands in the empty air for a moment: he has not noticed yet
      wait: still && G.y < -120 ? .36 : 0
    };
    if (high) HI.classList.remove("on");
  };
  on(window, "pointerup", release);
  on(window, "pointercancel", release);
  // which drawing of the fall it is now
  function falling(d) {
    if (d.top > -46) return "e5";
    if (d.hits) return "d9";
    if (d.wall) return (d.wall.t < .34 ? "e3" : "e4") + (d.wall.side < 0 ? "~" : "");
    if (d.wait > 0) return "d5";
    if (d.thrown) return d.t < .24 ? d.thrown < 0 ? "e1~" : "e1" : "e2";
    return d.t < .27 ? "d6" : d.t < .45 ? "d7" : "d8";
  }
  // he falls, sticks to the side of the screen when he is thrown at it, slides down, hits the ground, and bounces once
  function fallStep(dt) {
    const d = G.drop,
      v = screenNow(),
      R = finoReach(v);
    G.quiet = 0;
    d.p = falling(d);
    if (d.wait > 0) {
      d.wait -= dt;
      G.rot = lerp(G.rot, 0, .3);
      return;
    }
    if (d.wall) {
      d.wall.t += dt;
      G.rot = 0;
      if (d.wall.t > .34) G.y += 130 * dt;
      if (d.wall.t < 1.05 && G.y < 0) return;
      d.wall = null;
      d.thrown = d.t = d.vy = 0;
      d.vx = 0;
    }
    d.t += dt;
    d.vy += 2350 * dt;
    G.x += d.vx * dt;
    G.y += d.vy * dt;
    const at = P0.left + G.x;
    if (at < R.min || at > R.max) {
      const side = at > R.max ? 1 : -1;
      G.x = cl(G.x, R.min - P0.left, R.max - P0.left);
      if (!REST && Math.abs(d.vx) > 520 && G.y < -70 && !d.hits) {
        d.wall = {
          side,
          t: 0
        };
        d.vx = 0;
        G.sq = -.12;
        G.vs = -4;
        feathers(3, side);
        return;
      }
      d.vx *= -.45;
    }
    if (B.offsetTop + G.y < 4) {
      G.y = 4 - B.offsetTop;
      d.vy = Math.abs(d.vy) * .3;
    }
    d.top = Math.min(d.top, G.y);
    // rolled up like a ball he turns over and over; otherwise he only shakes
    if (d.p === "e2" && !d.hits) G.rot += d.vx * .62 * dt;else G.rot = lerp(d.p === "e2" ? 0 : G.rot, d.hits ? 0 : d.top < -46 ? Math.sin(G.clock * 21) * 5 : 0, .3);
    if (G.y < 0) return;
    G.y = 0;
    const hurt = d.top < -46;
    if (hurt && !d.hits++) {
      G.rot = 0;
      feathers(d.vy > 700 ? 6 : 3, 0);
      if (d.vy > 700) {
        G.vs = -9;
        G.sq = -.2;
        d.vy *= -.2;
        d.vx *= .3;
        return;
      }
    }
    G.drop = null;
    G.rot = 0;
    stay(v);
    G.vs = -5;
    if (REST) return;
    if (hurt) sulk();else gentle();
  }
  // the ground under him now is his place
  function stay(v = screenNow()) {
    const at = P0.left + G.x;
    settle(finoSpotAt(v, at));
    G.x = at - P0.left;
  }
  // a few feathers fly off him
  function feathers(n, side) {
    if (REST || flying || !IM.down1 || !IM.down2 || !IM.down3) return;
    const q = B.getBoundingClientRect(),
      k = q.width / 190,
      x = q.left + G.x + q.width * (.5 + side * .3),
      y = q.top + G.y + q.height * (side ? .5 : .82);
    fall(Array.from({
      length: n
    }, (_, i) => ({
      k: "down" + (1 + i % 3),
      x: x + rnd(-40, 40) * k,
      y,
      vx: (side ? -side * rnd(30, 170) : (i % 2 ? 1 : -1) * rnd(60, 230)) * k,
      vy: -rnd(120, 330) * k,
      g: 330 * k,
      z: rnd(.16, .27) * Math.max(.7, k),
      r: rnd(0, 6),
      vr: rnd(-3, 3),
      l: 0,
      m: rnd(1.1, 1.7),
      s: 1
    })));
  }
  function gentle() {
    if (once("drop")) reel([["e6", .85], ["e7", .6], ["e8", 1.6, () => talk(byLang("مكان حلو يا {n}!", "A good spot, {n}!"), byLang("شكراً، هستناك هنا.", "Thank you, I will wait here."), 3200)]]);else reel([["e5", .16], ["e6", .7], ["e8", .9]]);
  }
  // he lies where he fell, sits up, rubs his head, gets up offended, tells the person off, and after a while forgives. Dropped again soon, he is quicker about it and has other words
  const HURT = {
      ar: [["كده يا {n}؟ {وقّعتني|وقّعتيني}!", "أنا زعلان {منك|منكي}."], ["آي! بالراحة عليّا يا {n}.", "أنا فينيكس، مش كورة."], ["وجعتني يا {n}.", "المرة الجاية {نزّلني|نزّليني} بالراحة."]],
      en: [["You dropped me, {n}!", "I am upset with you."], ["Ouch! Easy with me, {n}.", "I am a phoenix, not a ball."], ["That hurt, {n}.", "Next time, put me down gently."]]
    },
    AGAIN = {
      ar: ["تاني يا {n}؟!", "طب أنا مش بكلمك."],
      en: ["Again, {n}?!", "Now I am not talking to you."]
    };
  let hurts = Math.floor(Math.random() * 3),
    lastHurt = -1e3;
  function sulk() {
    const again = G.clock - lastHurt < 30,
      n = hurts++ % 3,
      tell = () => talk(...(again ? AGAIN[LN()] : HURT[LN()][n]), 4400);
    lastHurt = G.clock;
    G.act = null;
    reel([
      ...(again ? [["d9", .4], ["d10", .5], ["d12", .8]] : [["d9", .6], ["d10", .8], ["d11", .95], ["d12", 1.25]]),
      ["d13", .8],
      ...[[["e9", 1.9, tell], ["d14", 1.2], ["d15", 1.7]], [["e10", 1.8, tell], phone() ? ["e11", 1.5] : ["e12", 1.5, walk], ["d15", 1.4]], [["e11", 2.2, tell], ["d14", 1.2], ["d15", 1.3]]][n],
      ["d16", again ? 3.4 : 2.3],
      ["e13", 1.1],
      ["e14", 1],
      ["e15", 1.7, () => again || talk(byLang("خلاص، سامحتك يا {n}.", "Fine, I forgive you, {n}."), "", 2600)],
      ["e16", 1.2]
    ], () => feel("smile", 1.2));
  }
  // too offended to stay: a few steps away, to the side that has room
  function walk() {
    const v = screenNow(),
      dir = P0.left + G.x > finoReach(v).min + 130 ? -1 : 1;
    if (dir > 0) G.show.p = "e12~";
    G.walk = {
      dir,
      till: G.clock + 1.4
    };
  }
  // the same without a mouse: the arrows move him while he is chosen
  B.addEventListener("keydown", e => {
    const d = {
      ArrowLeft: -1,
      ArrowRight: 1
    }[e.key];
    if (!d || !shut() || flying || BD || G.drop) return;
    e.preventDefault();
    if (acting()) G.show = G.walk = null;
    const v = screenNow();
    settle((cl(P0.left + d * (e.shiftKey ? 96 : 24), finoReach(v).min, finoReach(v).max) + v.size / 2) / v.width);
  });
  // what he calls the person, and in which language. Until the person writes something he greets once in Arabic and once in English; after that he keeps to the person's own language
  let KNOWN = null;
  const LN = () => KNOWN || G.ln || "en",
    byLang = (ar, en) => LN() === "ar" ? ar : en;
  const GREET = {
    ar: [["إزيك يا {n}؟", "أنا فينو، تحت أمرك."], ["مساء الخير يا {n}!", "{اسألني|اسأليني} بالعربي أو بالإنجليزي."], ["{منوّر|منوّرة} يا {n}!", "أساعدك في إيه؟"]],
    en: [["How are you, {n}?", "I am Fino. It’s my pleasure to help you."], ["Good evening, {n}!", "Ask me in Arabic or English."], ["Hello, {n}!", "What can I find for you?"]]
  };
  function hello(yes) {
    if (acting()) return;
    clearTimeout(talkT);
    if (yes && shut() && !G.tease) G.wave = 1.5;
    if (yes) {
      G.ln = KNOWN || (G.ln === "ar" ? "en" : "ar");
      G.gr = G.gr || {
        ar: 0,
        en: 0
      };
      const g = GREET[G.ln].map(x => [x[0].replace("مساء الخير", PART().ar).replace("Good evening", PART().en), x[1]]);
      BD && BD.ny ? say(...(BD.st === "gopen" ? NY_HAT : NY_WISH)[G.ln]) : BD && BD.st === "lit" ? say(...WISH[G.ln]) : say(...g[G.gr[G.ln]++ % g.length]);
    }
    HI.classList.toggle("on", yes && shut());
  }
  // a line of his own. It shows beside him, with the box open or shut; on a phone only while the box is shut
  function talk(b, s, ms = 4200) {
    clearTimeout(talkT);
    if (phone() && !shut()) return;
    say(b, s);
    HI.classList.add("on");
    talkT = setTimeout(() => {
      HI.classList.remove("on");
      if (G.offer && shut()) {
        G.offer = null;
        if (++G.ignored >= 2) {
          G.ignored = 0;
          feel("sulk", 4);
        }
      }
      G.offer = null;
    }, ms);
  }
  function hop(x, y, o = {}) {
    const d = Math.hypot(x - G.x, y - G.y);
    G.hop = {
      x0: G.x,
      y0: G.y,
      x1: x,
      y1: y,
      u: 0,
      d: o.d || .3 + d / 900,
      arc: o.arc ?? Math.min(70, 18 + d * .4),
      spin: o.spin || 0,
      then: o.then,
      p: o.p
    };
  }
  const LIM = () => {
    const r = B.offsetLeft + B.offsetWidth / 2,
      w = APP.clientWidth;
    return {
      l: -Math.max(0, Math.min(200, r - 80)),
      r: w - r,
      u: -Math.max(0, Math.min(150, B.offsetTop - 10)),
      d: phone() ? 40 : 104
    };
  };
  function dodge() {
    const L = LIM(),
      dx = G.px - G.x,
      dy = G.py - G.y,
      side = Math.abs(dx) >= Math.abs(dy) * .85;
    G.tease++;
    G.still = 0;
    G.rest = 0;
    feel("wow", .32);
    const land = () => feel("tease", 1.35);
    let x = G.x,
      y = G.y,
      o = {
        then: land
      };
    if (side) {
      const s = dx > 0 ? -1 : 1;
      x = G.x + s * 132;
      y = 0;
      if (x < L.l || x > L.r + 34) {
        x = cl(G.px - s * 122, L.l, L.r);
        o.arc = 118;
        o.spin = 1;
      } else if (x > L.r - 16) {
        x = L.r;
        o.then = () => {
          show("peek~", 1.25);
          G.peek = {
            t: 1.2,
            x: L.r - 78,
            y: 0
          };
        };
      }
    } else if (dy > 0) {
      y = Math.max(L.u, G.py - 138);
      o.arc = 14;
      o.spin = 1;
      o.then = () => {
        land();
        G.peek = {
          t: .75,
          x: G.x + (G.px > 0 ? -112 : G.x < -60 ? 112 : -112),
          y: 0
        };
      };
    } else {
      y = L.d;
      o.arc = 0;
      o.d = .2;
      o.then = () => {
        G.peek = {
          t: .6,
          x: G.x,
          y: L.d - 46,
          wink: 1
        };
      };
    }
    hop(cl(x, L.l, L.r), y, o);
    if (G.tease === 1) hello(true);else {
      clearTimeout(talkT);
      const sub = byLang("{اسألني|اسأليني} بالعربي أو بالإنجليزي.", "Ask me in Arabic or English.");
      if (G.tease === 2) say(byLang("فاتتك!", "Missed me!"), sub);else say(byLang(["أنا هنا يا {n}!", "أسرع شوية!", "{قربت|قربتي}!"], ["Over here, {n}!", "Too slow!", "Almost!"])[G.tease % 3], sub);
    }
  }
  function caught() {
    G.rest = 9;
    G.shake = .5;
    feel("laugh", 1.1);
    say(byLang("{مسكتني|مسكتيني} يا {n}!", "You caught me, {n}!"), byLang("{اضغط|اضغطي} عليّا {واسألني|واسأليني}.", "Press me, and ask me."));
    setTimeout(() => wink(.7), 900);
  }
  const near = () => G.px === null ? 1e3 : Math.hypot(G.px - G.x, G.py - G.y);
  function wake() {
    if (REST) return;
    const slept = G.quiet > SLEEP;
    G.quiet = 0;
    if (slept && !calm) {
      feel("wake", 1.7);
      hop(G.x, G.y, {
        arc: 44,
        d: .42
      });
      if (once("nap")) setTimeout(() => talk(byLang("أنا مكنتش نايم يا {n}!", "I was not sleeping, {n}!"), byLang("كنت بريّح عيني بس.", "I was only resting my eyes."), 3600), 1250);
    }
  }
  const SLEEP = 150;
  on(window, "pointermove", e => {
    wake();
    if (e.pointerType !== "touch" && !(held && held.on)) point(e.clientX, e.clientY);
  }, {
    passive: true
  });
  on(window, "pointerdown", () => wake(), {
    passive: true
  });
  on(window, "keydown", () => wake());
  on(document, "pointerleave", () => {
    G.px = null;
  });
  function point(cx, cy) {
    const position = finoPointer(B, cx, cy);
    if (!position) {
      G.px = null;
      return;
    }
    const { x, y } = position;
    if (G.px !== null) {
      const d = Math.hypot(x - G.px, y - G.py);
      if (d > 3) G.still = 0;
      // round and round him, or a shaken mouse: he gets dizzy
      const an = Math.atan2(y - G.y, x - G.x);
      if (G.lastA !== null && near() < 330) {
        let da = an - G.lastA;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        G.spin = G.spin * .995 + da;
      }
      G.lastA = an;
      if (d > 16) {
        const s = Math.sign(x - G.px);
        if (G.dir && s && s !== G.dir) G.turns.push(G.clock);
        if (s) G.dir = s;
        G.turns = G.turns.filter(k => G.clock - k < 1.1);
      }
      if ((Math.abs(G.spin) > 13 || G.turns.length >= 6) && !G.dizzy && !calm) {
        G.dizzy = 2.4;
        G.spin = 0;
        G.turns = [];
        G.offer = null;
        feel("dizzy", 2.4);
        talk(byLang("بالراحة يا {n}، راسي بتلف!", "Slow down, {n}, my head is turning!"), "", 2600);
      }
    }
    G.px = x;
    G.py = y;
    G.pt = G.clock;
  }
  const raf = f => requestAnimationFrame(f);
  function tick(dt, blind) {
    G.clock += dt;
    const c = G.clock,
      open = !shut(),
      act = G.act && G.act.till > c ? G.act.n : null,
      sleeping = !calm && (REST || G.quiet > SLEEP),
      feeling = sleeping ? "sleep" : act || (G.busy ? "read" : G.mood),
      glad = G.mood === "proud" && !act,
      sad = G.mood === "sad",
      free = !specialRunning && !held && !G.drop && !acting() && !REST && !BD && !MN && !open && !glad && !sad && !calm && !flying && !G.offer && !G.dizzy && !sleeping,
      has = G.px !== null,
      dist = has ? Math.hypot(G.px, G.py) : 1e3,
      nr = near();
    G.still += dt;
    G.rest -= dt;
    G.quiet += dt;
    if (G.dizzy > 0 && G.dizzy <= dt && !open) {
      show("fall", 1.5);
      G.vs = -5;
    }
    G.dizzy = Math.max(0, G.dizzy - dt);
    G.land = Math.max(0, G.land - dt);
    if (G.show && G.show.till <= c) {
      const next = G.show.next;
      G.show = null;
      next && next();
    }
    G.spin *= Math.exp(-dt * .5);
    // 1. where he goes
    if (free && !G.hop) {
      if (nr < 76 && G.rest <= 0) {
        G.peek = null;
        // one leap aside, then he lets himself be caught: he is there to be pressed, and to be carried
        if (G.tease && !G.gave) {
          G.gave = 1;
          caught();
        } else {
          G.gave = 0;
          dodge();
        }
      } else if (G.peek) {
        G.peek.t -= dt;
        if (G.peek.t <= 0) {
          const p = G.peek;
          G.peek = null;
          hop(p.x, p.y, {
            arc: p.wink ? 0 : 26,
            then: () => {
              wink(.7);
              feel("smile", .9);
              if (p.wink) G.peek = {
                t: .9,
                x: G.x,
                y: 0
              };
            }
          });
        }
      } else if (has && dist < 290 && G.tease) {
        G.away = 0;
        if (G.still > 1.15 && nr < 210 && nr > 76 && !G.peck && G.rest <= 0) {
          G.peck = {
            u: 0,
            dx: G.px - G.x,
            dy: G.py - G.y
          };
          G.still = -1.2;
        }
      } else {
        G.away += dt;
        if (G.away > .7 && (G.x || G.y || G.tease)) {
          G.tease = 0;
          hello(false);
          if (Math.hypot(G.x, G.y) > 2) hop(0, 0, {
            spin: Math.random() < .5 ? 1 : 0,
            then: () => wink(.5)
          });
        }
      }
    }
    if ((open || glad || sad || G.offer || sleeping) && !(BD && BD.busy) && !(MN && MN.busy) && !held && !G.drop && !G.hop && !(G.show && G.show.p === "hang") && (Math.abs(G.x) > 1 || Math.abs(G.y) > 1)) {
      G.tease = 0;
      G.peek = null;
      hop(0, 0);
    }
    if (G.hop) {
      const h = G.hop;
      h.u += dt / h.d;
      const u = cl(h.u, 0, 1),
        a = u < .16 ? 0 : (u - .16) / .84,
        e = a * a * (3 - 2 * a);
      if (u < .16) G.sq = lerp(G.sq, -.2, .5);
      const ox = G.x,
        oy = G.y;
      G.x = lerp(h.x0, h.x1, e);
      G.y = lerp(h.y0, h.y1, e) - Math.sin(a * Math.PI) * h.arc;
      const vx = (G.x - ox) / Math.max(dt, .001),
        vy = (G.y - oy) / Math.max(dt, .001);
      X.lx = lerp(X.lx, cl(-vx * .07, -46, 46), .4);
      X.ly = lerp(X.ly, cl(-vy * .06, -40, 40), .4);
      G.rot = lerp(G.rot, cl(vx * .028, -20, 20), .3);
      if (u > .16) G.sq = lerp(G.sq, cl(Math.abs(vy) * .00022, 0, .16), .4);
      G.tw = h.spin * e * Math.PI * 2;
      if (h.u >= 1) {
        G.hop = null;
        G.x = h.x1;
        G.y = h.y1;
        G.tw = 0;
        G.land = h.arc > 12 ? .13 : 0;
        G.vs = -(h.arc > 8 ? 4.4 : 2);
        h.then && h.then();
      }
    } else if (G.drop) fallStep(dt);else if (G.walk) {
      const w = G.walk;
      G.quiet = 0;
      G.x += w.dir * (w.special ? 250 : 62) * dt;
      G.rot = Math.sin(c * 13) * 3.4;
      if (c >= w.till) {
        G.walk = null;
        G.rot = 0;
        if (w.special) { G.x = w.target; w.then(); } else stay();
      }
    } else if (held && held.on) {
      // carried: he swings behind the hand, and his feathers trail
      const f = Math.exp(-dt * 9);
      held.vx *= f;
      held.vy *= f;
      X.lx = lerp(X.lx, cl(-held.vx * .05, -46, 46), .3);
      X.ly = lerp(X.ly, cl(-held.vy * .05, -40, 40), .3);
      G.rot = lerp(G.rot, cl(held.vx * .024, -26, 26) + Math.sin(c * 5) * 2.4, .16);
      G.sq = lerp(G.sq, .06, .2);
      G.quiet = 0;
    } else {
      // put down almost in his own corner, he slides the last few dots into it
      if (acting() && G.y === 0) G.x *= Math.exp(-dt * 5);
      X.lx *= Math.exp(-dt * 7);
      X.ly *= Math.exp(-dt * 7);
      G.rot *= Math.exp(-dt * 11);
      G.vs += (-G.sq * 330 - G.vs * 13) * dt;
      G.sq += G.vs * dt;
    }
    // 2. where he looks: the thing he talks about, then your typing, then the mouse, then around him
    const F = FEEL[feeling] || FEEL.wait;
    let ty = 0,
      tp = 0,
      tl = 0;
    const looking = has && G.pt > c - 6;
    if (G.eyesTo && G.eyesTo.till > c) {
      ty = G.eyesTo.x;
      tp = G.eyesTo.y;
    } else if (looking) {
      ty = cl((G.px - G.x) / 210, -1, 1);
      tp = cl((G.py - G.y) / 210, -1, 1);
      tl = ty * .09;
    } else if (G.look.till > c) {
      ty = G.look.x;
      tp = G.look.y;
      tl = G.look.x * .12;
    }
    if (sad && !act) {
      ty *= -.45;
      tp = .45 + .4 * Math.sin(c * .7);
      tl = .05 * Math.sin(c * .5);
    }
    if (G.busy) ty = tp = 0;
    if (glad) {
      tl = Math.sin(c * 9) * .12;
      ty = 0;
      tp = -.1;
    }
    if (sleeping) {
      ty = tp = 0;
      tl = .03 * Math.sin(c * .8);
    }
    if (G.asked && G.wink) ty = tp = 0;
    let gx = ty,
      gy = tp;
    if (G.dizzy) {
      gx = Math.cos(c * 11);
      gy = Math.sin(c * 11);
      ty = Math.cos(c * 5) * .6;
      tp = Math.sin(c * 5) * .5;
      tl = Math.sin(c * 5) * .22;
    }
    // 3. small life when nobody touches him
    G.next -= dt;
    if (G.next < 0 && !acting() && !held && !G.drop && !(BD && BD.busy) && !(MN && MN.busy) && !G.hop && !G.busy && !calm && !sleeping && !act && !G.offer) {
      G.next = rn(1.7, 3.6);
      let r = Math.random();
      if (G.hat && r >= .575 && r < .62) r = .7;
      if (sad) G.look = {
        x: .6,
        y: -.6,
        till: c + 1.4
      };else if (glad) {
        if (r < .6 && !flying) hop(G.x, G.y, {
          arc: 34,
          d: .55,
          spin: 1
        });
      } else if (looking) {
        if (r < .26) wink(.55);else if (r < .42) feel("curious", 1.1);else if (r < .56) feel("smile", 1.4);else if (r < .68) feel(G.px < G.x ? "smirkL" : "smirkR", 1.3);
      } else if (r < .4) G.look = {
        x: rn(-1, 1),
        y: rn(-1, .7),
        till: c + rn(.7, 1.5)
      };else if (r < .56) {
        wink(.6);
        feel("smile", .9);
      } else if (r < .575) feel("curious", 1.3);else if (r < .59) feel("turn", 1.5);else if (r < .6) feel("notes", 2.2);else if (r < .608) feel("rest", 3);else if (r < .612) feel("coin", 2);else if (r < .62) feel("think", 2);else if (r < .63) feel("close", 1.3);else if (r < .64) feel("sneeze", 2.6);else if (r < .645) feel("chew", 2.4);else if (r < .65) feel("whistle", 2.2);else if (r < .66) feel("sing", 2.6);else if (r < .68) feel("dream", 2.4);else if (r < .69) feel("grin", 1.3);else if (r < .71) feel("yum", 1.6);else if (r < .76 && open && !phone()) hang();else if (r < .8 && !open) hop(0, 0, {
        arc: 26,
        d: .42
      });else if (r < .88 && !open) hop(0, 0, {
        arc: 56,
        d: .62,
        spin: 1
      });else G.shake = .45;
    }
    G.blink -= dt;
    if (G.blink < 0) {
      G.blink = Math.random() < .2 ? .34 : rn(1.8, 4.6);
      if (FRONT[X.f2] && !G.film && !G.asked) G.film = {
        q: FILM[Math.random() < .12 ? "slow" : "blink"],
        i: 0,
        t: 0
      };else G.lid = .15;
    }
    for (const k of ["wink", "lid", "shake", "nod"]) G[k] = Math.max(0, G[k] - dt);
    let kx = 0,
      ky = 0;
    if (G.peck) {
      const p = G.peck;
      p.u += dt / .42;
      const a = p.u < .35 ? p.u / .35 : p.u < .5 ? 1 : 1 - (p.u - .5) / .5,
        m = Math.hypot(p.dx, p.dy) || 1,
        go = Math.min(m - 26, 70);
      kx = p.dx / m * go * a * a;
      ky = p.dy / m * go * a * a;
      G.rot = lerp(G.rot, p.dx / m * 16 * a, .5);
      if (p.u >= 1) {
        G.peck = null;
        wink(.6);
        feel("suspect", .9);
        say(byLang("{جرّبني|جرّبيني}!", "I dare you!"), byLang("{اسألني|اسأليني} بالعربي أو بالإنجليزي.", "Ask me in Arabic or English."));
      }
    }
    let by = 0,
      sq = G.sq * (G.hop ? .3 : .75),
      rot = G.rot + (G.shake ? Math.sin(G.shake * 52) * 8 : 0);
    if (glad && !G.hop) {
      by = -Math.abs(Math.sin(c * 7)) * 13;
      sq += -.06 * Math.cos(c * 14);
      rot += Math.sin(c * 7) * 6;
    }
    if (sad) by = 3;
    if (G.busy) by = Math.sin(c * 16) * 1.5;
    if (sleeping) by = 2 + 1.5 * Math.sin(c * 1.2);
    if (G.nod) by += Math.sin(G.nod * 26) * 3;
    // 4. choose the face, then let every value glide to its place
    const e = 1 - Math.exp(-dt * 13),
      e2 = 1 - Math.exp(-dt * 9);
    G.wave = Math.max(0, G.wave - dt);
    G.gx = lerp(G.gx || 0, ty, 1 - Math.exp(-dt * 16));
    G.gy = lerp(G.gy || 0, F.down ? .8 : tp, 1 - Math.exp(-dt * 16));
    let f = F.f,
      quick = 0;
    if (!f) {
      const qx = G.qx || 0,
        qy = G.qy || 0;
      G.qx = Math.abs(G.gx - qx * .62) > .42 ? Math.sign(Math.round(G.gx * 1.25)) : qx;
      G.qy = Math.abs(G.gy - qy * .62) > .46 ? Math.sign(Math.round(G.gy * 1.15)) : qy;
      f = DIR[(G.qy || 0) + 1][(G.qx || 0) + 1];
      // looking straight: a small glance is made with the eyes alone, the head follows only when it is far
      if (f === "c0") {
        const ax = Math.abs(G.gx),
          ay = Math.abs(G.gy),
          on = X.f2 !== "c0" && FRONT[X.f2] ? .13 : .2;
        if (Math.max(ax, ay) > on) f = ax >= ay ? G.gx < 0 ? "el" : "er" : G.gy < 0 ? "eu" : "ed";else if (F.sm) f = X.f2 === "sm2" || X.f2 === "sm1" && X.k >= 1 ? "sm2" : "sm1";
      }
      G.ff = null;
      if (G.asked && G.wink && FRONT[X.f2]) {
        G.asked = false;
        G.film = {
          q: FILM[G.ws === 1 ? "winkL" : "winkR"],
          i: 0,
          t: 0
        };
        G.lid = 0;
      }
    } else {
      G.qx = G.qy = 0;
      G.film = null;
      // a feeling with its own films: one is chosen, played, and its last drawing held (or played round while he laughs)
      if (F.q) {
        if (!G.ff || G.ff.F !== F || act && G.ff.a !== G.act) {
          let i = Math.floor(Math.random() * F.q.length);
          if (F.q.length > 1 && i === F.last) i = (i + 1) % F.q.length;
          F.last = i;
          G.ff = {
            F,
            a: G.act,
            q: F.q[i],
            i: 0,
            t: 0
          };
        }
        const m = G.ff;
        m.t += dt * 1000;
        while (m.t > m.q[m.i][1]) {
          m.t -= m.q[m.i][1];
          if (m.i < m.q.length - 1) m.i++;else if (F.loop) m.i = F.loop;else break;
        }
        f = m.q[m.i][0];
        quick = m.i > 0 || /^(sm|to|ck|rb|tk|lf|pr|sy|jy|id|cu|rd|db|sd|so|ca|su|sl|wk|dz|sn|cl|ht|ch|wd)/.test(X.f2) ? 2 : 0;
      } else G.ff = null;
    }
    if (G.film) {
      const m = G.film;
      m.t += dt * 1000;
      while (m.i < m.q.length && m.t > m.q[m.i][1]) {
        m.t -= m.q[m.i][1];
        m.i++;
      }
      if (m.i < m.q.length) {
        f = m.q[m.i][0];
        quick = 1;
      } else G.film = null;
    }
    if (G.wink <= 0) G.asked = false;
    if (G.voice) {
      const m = G.voice;
      if (!HI.classList.contains("on") && G.clock > m.at + .4 || sleeping || flying) G.voice = null;else if (G.clock >= m.at && !G.hop && !G.dizzy && !G.peck && F !== FEEL.tease && !G.film) {
        m.t += dt * 1000;
        while (m.i < m.q.length && m.t > m.q[m.i][1]) {
          m.t -= m.q[m.i][1];
          m.i++;
        }
        if (m.i < m.q.length) {
          f = m.q[m.i][0];
          quick = 2;
          G.blink = Math.max(G.blink, .3);
        } else {
          G.voice = null;
          if (act) G.act = null;
        }
      }
    }
    X.hold -= dt;
    if (X.k < 1) X.k = Math.min(1, X.k + dt / (quick === 2 ? .05 : quick ? .03 : .085));
    if (f !== X.f2 && (quick || X.k >= 1 && X.hold <= 0)) {
      const same = (FRONT[f] || quick) && (FRONT[X.f2] || /^([bw]\d|sm|to|ck|rb|tk|ts|lf|pr|sy|jy|sg|sc|wh|sh1|id|cu|rd|db|sd|so|ca|su|sl|wk|dz|sn|cl|ht|ch|wd)/.test(X.f2));
      X.f1 = X.f2;
      X.f2 = f;
      X.k = 0;
      X.hold = quick || same ? 0 : .07;
      X.mir = F.mir || 0;
      if (!same) X.pv += F.f ? -3.4 : -1.1;
    }
    X.pv += (-X.pop * 300 - X.pv * 17) * dt;
    X.pop += X.pv * dt;
    const hp = G.hop,
      talking = G.voice && c >= G.voice.at - .05,
      wv = G.wave ? Math.min(1, G.wave * 4, (1.5 - G.wave) * 6) : 0;
    let pz = null;
    if (held && held.on && !sleeping) pz = inHand();else if (G.drop && !sleeping) pz = G.drop.p || "d6";else if (hp) {
      const u = cl(hp.u, 0, 1),
        a = u < .16 ? 0 : (u - .16) / .84;
      pz = hp.p || (hp.arc < 12 ? "gr1" : u < .16 ? "j1" : a < .3 ? "j2" : a < .86 ? "j3" : "j4");
    } else if (G.land > 0) pz = "j4";else if (G.show) pz = G.show.p;else if (G.wave > 0 && !act) pz = LEFT ? "gr2" : "gr3";else if (G.point && G.point.till > c) pz = G.point.p;else if (G.busy) pz = G.bz || (G.bz = Math.random() < .6 ? "rp" : "mg");else {
      const Q = POSE[feeling];
      if (!Q) {
        G.pf = null;
        pz = "gr1";
      } else {
        if (!G.pf || G.pf.n !== feeling || act && G.pf.a !== G.act) G.pf = {
          n: feeling,
          a: G.act,
          q: Q[Math.floor(Math.random() * Q.length)],
          i: 0,
          t: 0
        };
        const m = G.pf;
        m.t += dt * 1000;
        while (m.t > m.q[m.i][1]) {
          m.t -= m.q[m.i][1];
          if (m.i < m.q.length - 1) m.i++;else if (ROUND[feeling]) m.i = 0;else break;
        }
        pz = m.q[m.i][0];
      }
      if (talking && (BODY[pz] || [])[2]) pz = "gr1";
    }
    if (!G.busy) G.bz = null;
    if (X.bk < 1) X.bk = Math.min(1, X.bk + dt / (hp ? .045 : .09));
    if (pz !== X.b2 && (X.bk >= 1 || hp)) {
      X.b1 = X.b2;
      X.b2 = pz;
      X.bk = 0;
      if (!hp) X.pv -= 1.6;
    }
    const beat = (F.fl || 0) * Math.sin(c * 17) * .2 + (hp ? Math.sin(c * 30) * .16 : 0);
    X.fl = lerp(X.fl, beat, .5);
    X.fan = lerp(X.fan, F.fan || 0, e);
    const resY = F.f ? 0 : ty - (G.qx || 0) * .7,
      resP = F.f ? 0 : tp - (G.qy || 0) * .7;
    X.yaw = lerp(X.yaw, F.f ? ty * .5 : resY, e);
    X.pitch = lerp(X.pitch, F.f ? tp * .4 : resP, e);
    X.tilt = lerp(X.tilt, tl + (F.ti || 0) + (G.dizzy ? Math.sin(c * 6) * .13 : 0), e);
    X.amp = lerp(X.amp, sad || sleeping ? .5 : glad ? 1.8 : G.hop ? 1.6 : 1, .1);
    X.t += dt * (sad || sleeping ? .5 : glad ? 2 : 1);
    X.br = Math.sin(c * (sleeping ? 1.2 : sad ? 1.1 : 2.1)) * (sleeping ? 1.7 : 1);
    X.tail = lerp(X.tail, Math.sin(c * 1.1) * .03 + (glad || act === "laugh" ? Math.sin(c * 8) * .05 : 0) - X.lx * .0025, .2);
    const bl = G.lid ? Math.sin(cl(G.lid / .15, 0, 1) * Math.PI) : 0,
      wk = G.wink ? Math.min(1, G.wink / .1, (1 - G.wink) / .1) : 0,
      V = {
        t: X.t,
        amp: X.amp,
        lx: X.lx,
        ly: X.ly,
        br: X.br,
        yaw: X.yaw,
        pitch: X.pitch,
        tilt: X.tilt + (wk ? (G.ws === 1 ? -.05 : .05) * wk : 0),
        fan: X.fan,
        wl: X.fl + (X.b2 === "gr2" ? Math.sin(c * 14) * .2 * wv : 0),
        wr: -X.fl + (X.b2 === "gr3" ? Math.sin(c * 14) * .2 * wv : 0),
        b1: X.b1,
        b2: X.b2,
        bk: X.bk,
        fy: 0,
        dip: X.pop * 60 + (sad ? 10 : sleeping ? 16 : 0),
        lean: 0,
        f1: X.f1,
        f2: X.f2,
        k: X.k * X.k * (3 - 2 * X.k),
        mir: X.mir,
        l1: bl,
        l2: bl,
        hat: G.hat || 0
      };
    G.V = V;
    for (const el of [B, SM]) {
      if (blind || !el.offsetWidth) continue;
      const bigOne = el === B,
        x = bigOne ? G.x + kx : 0,
        y = (bigOne ? G.y + ky : 0) + by * (bigOne ? 1 : .35),
        w = Math.cos(G.tw),
        fx = Math.abs(w) < .1 ? .1 * Math.sign(w || 1) : w;
      el.firstChild.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${(fx * (1 - sq * .8)).toFixed(3)},${(1 + sq).toFixed(3)})`;
      el.pup.draw(V);
    }
    // what can be pressed follows him when he leaps aside
    const at = `${Math.round(G.x)}px,${Math.round(G.y)}px`;
    if (at !== G.at) {
      G.at = at;
      B.style.setProperty("--gx", Math.round(G.x) + "px");
      B.style.setProperty("--gy", Math.round(G.y) + "px");
    }
    G.hx = lerp(G.hx, G.x, 1 - Math.exp(-dt * 10));
    {
      const H = BODY[X.b2.replace("~", "")] || BODY.gr1,
        k = B.offsetWidth / 290,
        m = X.b2.endsWith("~"),
        L = H[m ? 4 : 3],
        q = LEFT || P0.bubble.over ? 0 : Math.min(0, 72 - (L * k + 12));
      X.ext = lerp(X.ext, q, 1 - Math.exp(-dt * 16));
    }
    if (!P0.bubble.over) G.hx = LEFT ? Math.max(G.hx, G.x + kx) : Math.min(G.hx, G.x + kx);
    G.hy = lerp(G.hy, Math.min(0, G.y), 1 - Math.exp(-dt * 10));
    G.room = lerp(G.room || 0, BD && BD.mv && BD.al > .5 ? 1 : 0, calm ? 1 : 1 - Math.exp(-dt * 12));
    HI.style.setProperty("--bx", specialHiding ? "0px" : (G.hx + (LEFT ? 0 : Math.min(0, X.ext, -92 * G.room))).toFixed(1) + "px");
    HI.style.setProperty("--by", specialHiding ? "0px" : (G.hy - (LEFT ? 70 * G.room : 0)).toFixed(1) + "px");
    if (!blind && SAD && SAD.host.isConnected) SAD.draw(V);
    if (BD && !calm) cakeStep(dt);
    if (MN && !calm) mornStep(dt);
  }
  // with the box open he can hang from its lower edge, head down
  function hang() {
    const q = box.getBoundingClientRect(),
      b = B.getBoundingClientRect(),
      top = b.top + b.height * (54 - 36) / 290,
      y = q.bottom - top;
    if (y < -60 || y > 30 || b.left + b.width * .3 < q.left) return;
    hop(0, y - 6, {
      arc: 30,
      d: .4,
      then: () => {
        G.y = y;
        show("hang", 2.8);
        G.land = 0;
        setTimeout(() => {
          if (!G.hop) hop(0, 0, {
            arc: 20
          });
        }, 2850);
      }
    });
  }
  let SAD = null;
  function sadOne() {
    const h = root.querySelector(".sorry .pup");
    if (h) SAD = new Pup(h, "whole", .24);
  }
  let flying = false,
    BD = null,
    MN = null;
  B.onfocus = () => {
    if (B.matches(":focus-visible") && shut()) hello(true);
  };
  B.onblur = () => {
    if (!G.offer) hello(false);
  };
  B.onclick = () => {
    // the end of a carry is not a press
    if (performance.now() - carried < 400) return;
    const c = G.clock;
    G.taps = [...G.taps.filter(k => c - k < 2.6), c];
    wink(.6);
    G.vs = -6;
    if (REST) {
      rest(false);
      return;
    }
    const o = G.offer;
    G.offer = null;
    if (o && shut()) {
      G.ignored = 0;
      open(true);
      const ar = G.offerAr;
      inp.value = ar ? Q[o].ar : Q[o].t;
      ask(o, ar);
      return;
    }
    open(shut());
    if (special && !specialPaused && !specialSensitivePath(location.pathname)) specialTap();
    if (G.taps.length >= 4) {
      G.taps = [];
      feel("laugh", 2.6);
      show("fall", 1.6);
      G.shake = .5;
      talk(byLang("خلاص يا {n}، بتزغزغ!", "Stop, {n}, that tickles!"), "", 2600);
    }
  };

  // ── what he understands. Every line is a fixed rule on a figure already on the person's own screen: no AI, nothing is recorded ──
  let dwell = 0,
    last = null;
  // the mouse rests on a menu row whose page he can answer from: he says what is there. Each row once a day
  on(document, "pointerover", e => {
    if (e.pointerType === "touch" || REST || !shut() || calm) return;
    const t = e.target.closest?.("aside a[href], nav a[href]");
    clearTimeout(dwell);
    if (!t || t === last) return;
    const at = href => {
      const u = new URL(href, location.href);
      return u.pathname + u.search;
    };
    const q = START.questions.find(x => x.href && at(x.href) === at(t.href));
    if (!q || seen("tip:" + q.id)) return;
    dwell = setTimeout(() => notice(t, q), 650);
  });
  async function notice(t, q) {
    if (G.hop || flying || MN || BD) return;
    last = t;
    setTimeout(() => {
      if (last === t) last = null;
    }, 9000);
    G.tease = 0;
    const a = t.getBoundingClientRect(),
      b = B.getBoundingClientRect(),
      dx = a.left + a.width / 2 - b.left - b.width / 2,
      dy = a.top + a.height / 2 - b.top - b.height / 2,
      m = Math.max(Math.abs(dx), Math.abs(dy), 1);
    G.eyesTo = {
      x: dx / m,
      y: dy / m,
      till: G.clock + 1.6
    };
    feel("curious", .9);
    const A = await fetchAnswer(q.id).catch(() => null);
    if (!A || !shut() || dead || !once("tip:" + q.id)) return;
    feel("got", .8);
    hop(0, 0, {
      arc: 30,
      d: .4
    });
    G.offer = q.id;
    const ar = LN() === "ar";
    G.offerAr = ar;
    talk(A[ar ? "ar" : "en"].h, ar ? "{اضغط|اضغطي} عليّا {أوريك|أوريكي}." : "Press me: I will show you.", 6500);
    setTimeout(() => wink(.6), 900);
    setTimeout(() => {
      if (shut() && G.offer) G.point = {
        p: Math.abs(dx) > Math.abs(dy) * 1.15 ? dx < 0 ? "pl" : "pr" : "pu",
        till: G.clock + 1.9
      };
    }, 850);
  }
  // he reads while you type
  let was = "",
    knew = null;
  inp.addEventListener("input", () => {
    stopSpecial();
    const v = inp.value.trim(),
      ar = isAr(v);
    wrote = v;
    if (v.length > 1) KNOWN = G.ln = ar ? "ar" : "en";
    G.nod = .24;
    G.eyesTo = {
      x: -.55,
      y: -.9,
      till: G.clock + 1.6
    };
    const f = find(v),
      w = f.talk || !f.hits.length && !f.who && !f.idea && talkOf(v) || null,
      plain = !!w;
    if (plain) {
      home();
      if (phone()) {
        const l = w.id === "birthday" && BDAY ? [WISH[ar ? "ar" : "en"][0]] : [ar ? w.ar : w.en, ar ? w.arMore : w.enMore];
        out.insertAdjacentHTML("afterbegin", `<div class="none said" dir="${ar ? "rtl" : "ltr"}"><h2>${esc(you(l[0]))}</h2>${l[1] ? `<p>${esc(you(l[1]))}</p>` : ""}</div>`);
      }
    }
    if (w) {
      if (knew !== w) {
        knew = w;
        G.show = null;
        feel(w.feel, 2.4);
        if (w.id === "thanks") show("gr4", .95);else if (w.waves) {
          G.act = null;
          G.wave = 1.5;
        } else if (w.feel !== "care" && w.feel !== "shy") hop(0, 0, {
          arc: 28,
          d: .42
        });
        talk(w.id === "birthday" && BDAY ? WISH[ar ? "ar" : "en"][0] : ar ? w.ar : w.en, (ar ? w.arMore : w.enMore) || "", w.arMore ? 6500 : 3600);
      }
    } else if (was.length - v.length > 4 && !v) {
      knew = null;
      feel("bite", 1.3);
      G.show = null;
      talk(isAr(was) ? "{غيّرت|غيّرتي} رأيك؟" : "Changed your mind?", "", 2200);
    } else if (f.toRead) {
      if (knew !== "read" && v.length > 7) {
        knew = "read";
        feel("curious", 1.6);
        talk(ar ? "مش متأكد. {اضغط|اضغطي} Enter وأنا هفهم." : "Not sure yet. Press Enter and I will work it out.", "", 3000);
      }
    } else if (v.length > 2) {
      const hit = f.hits[0] || (f.idea ? "idea" : null);
      if (hit && knew !== hit) {
        knew = hit;
        feel("got", 1.2);
        hop(0, 0, {
          arc: 26,
          d: .4
        });
        if (f.ask) talk(ar ? "{تقصد|تقصدي} أنهي فيهم؟" : "Which of these do you mean?", "", 3000);else talk(ar ? "عرفت! {اضغط|اضغطي} Enter." : "I know this one! Press Enter.", "", 3000);
      } else if (!hit && f.people[0] && !(f.who && f.who.match === "near") && knew !== "p") {
        knew = "p";
        feel("smile", 1.2);
        talk(ar ? "لقيت " + (f.people[0].nameAr || f.people[0].name) + "." : "Found: " + f.people[0].name + ".", "", 2600);
      } else if (!hit && !f.people.length && !f.pages.length) {
        if (knew !== "no" && v.length > 7) {
          knew = "no";
          feel("dunno", 2.4);
          talk(ar ? "دي لسه مش عارفها." : "I do not know this one yet.", ar ? "دي أقرب إجابات عندي." : "These are the closest I have.", 3600);
        }
      } else if (!hit) knew = null;
    } else {
      knew = null;
      feel("read", 1);
    }
    was = v;
  });
  inp.addEventListener("keydown", e => {
    const v = inp.value.trim();
    const f = e.key === "Enter" && v ? find(v) : null;
    if (f && (f.talk || !f.hits.length && !f.who && !f.idea && talkOf(v))) {
      e.preventDefault();
      e.stopPropagation();
      inp.value = "";
      was = "";
      knew = null;
      home();
    }
  });
  function after(id) {
    const A = DONE[id];
    if (!A) return;
    const x = A.after || {
        feel: "smile",
        en: ["Here, {n}.", ""],
        ar: ["{اتفضل|اتفضلي} يا {n}.", ""]
      },
      p = A.show;
    feel(x.feel, p ? 5.4 : 3.8);
    if (p) show(p, 2.1);
    if (x.feel !== "care") hop(0, 0, {
      arc: 24,
      d: .4
    });
    const w = x[box.dir === "rtl" ? "ar" : "en"];
    talk(w[0], w[1] || "", 5600);
  }
  on(document, "scroll", e => {
    const t = e.target === document ? document.documentElement : e.target,
      y = t.scrollTop || 0,
      d = y - (t._y || 0);
    t._y = y;
    X.ly = cl(X.ly - d * .5, -46, 46);
    X.lx = cl(X.lx + d * .12, -20, 20);
    G.gust = (G.gust || 0) * .8 + Math.abs(d);
    if (G.gust > 900 && !G.act && !G.voice) {
      G.gust = 0;
      feel("wind", .8);
    }
  }, {
    capture: true,
    passive: true
  });
  let left = 0;
  on(document, "visibilitychange", () => {
    if (document.hidden) left = Date.now();else if (left && Date.now() - left > 25 * 60000 && shut() && !REST && !calm) {
      G.quiet = 0;
      hop(0, 0, {
        arc: 56,
        d: .6,
        spin: 1
      });
      feel("cheer", 1);
      talk(byLang("{نوّرت|نوّرتي} تاني يا {n}!", "Welcome back, {n}!"), byLang("مكانك زي ما سبته.", "I kept your place."), 3600);
    }
  });
  // drawn at full speed only while he does something; standing still he costs a few small pictures a second, asleep fewer, and nothing at all in a hidden tab
  let lastT = performance.now();
  const run = n => {
    if (dead) return;
    raf(run);
    if (HOST.hidden) return;
    const lively = held || G.drop || G.hop || G.peck || G.tease || G.act || G.show || G.voice || G.busy || G.dizzy || G.point || G.wave > 0 || G.film || MN || BD || flying || !shut() || G.mood !== "wait" || HI.classList.contains("on") || G.pt > G.clock - 1.2 && G.px !== null && Math.hypot(G.px, G.py) < 420,
      gap = REST || G.quiet > SLEEP ? 190 : lively ? 0 : G.quiet > 8 ? 66 : 32;
    if (n - lastT < gap) return;
    const dt = cl((n - lastT) / 1000, .001, .4);
    lastT = n;
    if (calm) {
      if (G.mood === G.drawn && n > 2500) return;
      G.drawn = G.mood;
      for (let i = 0; i < 40; i++) {
        G.blink = 9;
        G.next = 9;
        G.wink = 0;
        tick(1 / 40, i < 39);
      }
      return;
    }
    const k = Math.ceil(dt / .05);
    for (let i = 0; i < k; i++) tick(dt / k, i < k - 1);
  };
  raf(run);
  // ── he looks, then he answers ──
  let askNo = 0;
  const busy = on => {
    G.busy = on;
  };
  async function ask(id, ar, typed = "") {
    const no = ++askNo,
      o = Q[id];
    cur = id;
    setDir(ar);
    mood("wait");
    busy(true);
    out.innerHTML = `<div class="look">${ar ? "ببص لك في " : "Looking in "}<bdi>${esc(o.p || "Phoenix")}</bdi>…</div>`;
    const from = performance.now();
    let ok = true;
    try {
      // Asked, so always read again: an answer he fetched by himself is only for offering it.
      DONE[id] = {
        ...(await api.ask(id, ar, typed)),
        got: Date.now()
      };
    } catch {
      ok = false;
    }
    await new Promise(k => setTimeout(k, Math.max(0, 620 - (performance.now() - from))));
    if (no !== askNo || dead) return;
    busy(false);
    if (shut()) return;
    if (!ok) {
      failed(id, ar);
      return;
    }
    answer(id, ar);
    after(id);
  }
  // a page that cannot be read says so. He never shows a zero he is not sure of
  function failed(id, ar) {
    out.innerHTML = you(`<div class="none"><h2>${ar ? "مش عارف أقرا الصفحة دي دلوقتي." : "I could not read this page just now."}</h2><p>${ar ? "{جرّب|جرّبي} تاني بعد شوية، أو {افتح|افتحي} الصفحة نفسها." : "Try again in a moment, or open the page itself."}</p><div class="acts"><button class="btn p" data-go="${esc(id)}">${ar ? "{جرّب|جرّبي} تاني" : "Try again"}</button>${Q[id].href ? `<a class="btn" href="${esc(Q[id].href)}">${ar ? "{افتح|افتحي} الصفحة" : "Open the page"}</a>` : ""}</div></div>`);
    feel("dunno", 3);
  }
  // ── the stars ──
  const W = {
    en: {
      r: "Rate this answer",
      ask: ["", "I’m sorry. What happened?", "Oops. What went wrong?", "What was missing?"],
      line: ["", ["I let you down, {n}.", "I will learn from this one."], ["That was not good enough.", "I am sorry, {n}."], ["Half way there, {n}.", "Help me find what is missing."], ["Four! So close, {n}.", "Next time I want the fifth."]],
      sub: "Writing is optional. Your rating is already saved.",
      why: ["The figure is wrong", "This is not what I asked", "It is hard to understand"],
      ph: "Tell me what went wrong",
      send: "Send",
      skip: "Skip",
      told: "Thank you, {n}. I will do better.",
      good: "Thank you, {n}!",
      st: n => n + (n === 1 ? " star" : " stars")
    },
    ar: {
      r: "{قيّم|قيّمي} الإجابة",
      ask: ["", "أنا آسف. إيه اللي حصل؟", "يا خبر. إيه اللي غلط؟", "إيه اللي كان ناقص؟"],
      line: ["", ["خذلتك المرة دي يا {n}.", "هتعلم منها."], ["دي ماكانتش كفاية.", "أنا آسف يا {n}."], ["نص الطريق يا {n}.", "{ساعدني|ساعديني} ألاقي الناقص."], ["أربعة! قربت أوي يا {n}.", "المرة الجاية عايز الخامسة."]],
      sub: "الكتابة اختيارية. تقييمك اتسجل خلاص.",
      why: ["الرقم غلط", "مش ده اللي سألت عليه", "الإجابة مش مفهومة"],
      ph: "{اكتب|اكتبي} لي إيه اللي حصل",
      send: "{ابعت|ابعتي}",
      skip: "مش دلوقتي",
      told: "شكراً يا {n}. المرة الجاية هبقى أحسن.",
      good: "شكراً يا {n}!",
      st: n => n + " من 5"
    }
  };
  const T = () => W[box.dir === "rtl" ? "ar" : "en"],
    star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.6l-6 3.3 1.3-6.7-5-4.6 6.8-.8z"/></svg>';
  function rateRow(ar) {
    const w = W[ar ? "ar" : "en"];
    return you(`<div class="rate" id="rate"><b>${w.r}</b><div class="stars" role="group" aria-label="${w.r}">${[1, 2, 3, 4, 5].map(n => `<button data-star="${n}" aria-label="${w.st(n)}">${star}</button>`).join("")}</div><span class="say" role="status"></span></div>`);
  }
  let given = 0;
  const lit = n => root.querySelectorAll("[data-star]").forEach(b => b.classList.toggle("lit", +b.dataset.star <= n)),
    face = n => ["", "sad", "oops", "think", "grin", "happy"][n];
  out.addEventListener("pointerover", e => {
    const b = e.target.closest("[data-star]");
    if (b && e.pointerType !== "touch" && !flying && !out.querySelector(".sorry")) {
      lit(+b.dataset.star);
      mood(face(+b.dataset.star));
    }
  });
  out.addEventListener("pointerout", e => {
    const b = e.target.closest("[data-star]");
    if (b && !flying && !out.querySelector(".sorry")) {
      lit(given);
      mood("wait");
    }
  });
  function rate(n) {
    if (flying && given === n) return;
    send({
      question: base(cur),
      stars: n
    });
    stopFly();
    G.show = null;
    G.voice = null;
    given = n;
    lit(n);
    const R = $("rate"),
      say = R.querySelector(".say"),
      w = T();
    R.querySelector(".sorry")?.remove();
    say.textContent = "";
    if (n <= 3) {
      mood(n === 1 ? "sad" : n === 2 ? "sorry" : "curious");
      feel("star" + n, [0, 6.4, 5, 5.6][n]);
      if (n === 1) ember();
      G.shake = n === 2 ? .5 : 0;
      talk(...w.line[n], 4600);
      G.voice = null;
      R.insertAdjacentHTML("beforeend", you(`<div class="sorry"><div class="pic" role="img" aria-label="${["", "The phoenix is heartbroken", "The phoenix is embarrassed", "The phoenix is looking for what is missing"][n]}"><span class="pup"></span></div><div class="tx"><h3>${w.ask[n]}</h3><p>${w.sub}</p><div class="why">${w.why.map((x, i) => `<button class="btn" data-why="${i + 1}" aria-pressed="false">${x}</button>`).join("")}</div><textarea id="wrong" rows="2" maxlength="500" dir="auto" aria-label="${w.ph}" placeholder="${w.ph}"></textarea><div class="do2"><button class="btn p" data-send="1">${w.send}</button><button class="btn" data-skip="1">${w.skip}</button></div></div></div>`));
      sadOne();
      raf(() => out.scrollTo({
        top: R.offsetTop + R.offsetHeight - out.clientHeight + 1,
        behavior: calm ? "auto" : "smooth"
      }));
      // he takes notes while the person writes
      $("wrong").addEventListener("input", () => {
        mood("smile");
        feel("notes", 1.7);
      });
    } else if (n === 4) {
      say.textContent = you(w.good);
      mood("wait");
      if (calm) feel("grin", 3.4);else fly(undefined, true);
    } else {
      say.textContent = you(w.good);
      if (calm) {
        mood("happy", 2600);
        show("med", 2.6);
      } else {
        mood("happy");
        fly();
      }
    }
  }
  function pickWhy(b) {
    b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
    mood("smile");
    feel("care", 1.6);
  }
  function told() {
    send({
      question: base(cur),
      stars: given,
      reasons: [...root.querySelectorAll("[data-why][aria-pressed=true]")].map(b => +b.dataset.why),
      comment: $("wrong").value.trim()
    });
    const s = $("rate").querySelector(".sorry");
    s.classList.add("better");
    s.querySelector(".tx").innerHTML = `<h3>${you(T().told)}</h3>`;
    given = 0;
    mood("wait");
    feel("brave", 3.8);
    show("gr4", 1.1);
  }
  function skipWhy() {
    $("rate").querySelector(".sorry").remove();
    mood("wait");
    feel("smile", 1.6);
  }
  // ── the flight ──
  const LOOSE = "s-f1 s-f2 s-f3 s-f4 s-gl s-dv s-tw s-br c0 c1 c2 c3 c4 c5 gift gifto hat candle ribbon flame1 flame2 flame3 flame4 coal1 coal2 coal3 coal4 gold1 gold2 gold3 gold4 gold5 gold6 gold7 gold8 down1 down2 down3".split(" ");
  const sky = $("sky"),
    cx = sky.getContext("2d"),
    IM = {};
  // a picture that did not arrive is an empty one, so nothing of his stops halfway; it is asked for again next time
  const NONE = document.createElement("canvas"),
    coming = {};
  NONE.width = NONE.height = 1;
  const load = (names = LOOSE) => Promise.all(names.map(k => coming[k] || (coming[k] = new Promise(ok => {
      const i = new Image();
      i.onerror = () => {
        IM[k] = IM[k + "*"] = NONE;
        delete coming[k];
        ok();
      };
      i.onload = () => {
        IM[k] = i;
        if (k.startsWith("gold")) {
          const c = document.createElement("canvas");
          c.width = i.width;
          c.height = i.height;
          const g = c.getContext("2d");
          g.filter = "brightness(1.75) saturate(.9)";
          g.drawImage(i, 0, 0);
          IM[k + "*"] = c;
        }
        ok();
      };
      i.src = art(k);
    }))));
  const SPR = {
      f1: [360, 338],
      f2: [364, 338],
      f3: [360, 344],
      f4: [364, 338],
      gl: [360, 306],
      dv: [288, 276],
      tw: [302, 296],
      br: [304, 296]
    },
    rnd = (a, b) => a + Math.random() * (b - a),
    clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function route(x0, y0, Wd, H, side, first, small) {
    const X = f => side > 0 ? f * Wd : (1 - f) * Wd,
      a = [x0, y0],
      w = first ? [[X(.93), H * .58], [X(1), H * .44], [X(.76), H * .41], [X(.5), H * .47], [X(.24), H * .41], [X(-.04), H * .46], [X(-.3), H * .34], [X(-.16), H * .14], [X(.24), H * .13], [X(.62), H * .15], [X(.9), H * .3]] : [[X(.88), H * .58], [X(.72), H * .24], [X(.42), H * .13], [X(.06), H * .15], [X(-.28), H * .3], [X(-.24), H * .46], [X(.02), H * .46], [X(.26), H * .41], [X(.5), H * .47], [X(.76), H * .41], [X(1), H * .42], ...(y0 < H * .4 ? [[X(1.02), H * .2], [X(.6), H * .1]] : [[X(1.05), H * .58]])],
      p = (small ? loopRoute(x0, y0, Wd, H, side) : [[x0, y0 + 2], a, ...w, a, [x0, y0 + 4]]).map(([x, y]) => ({
        x,
        y
      }));
    const pts = [];
    for (let i = 1; i < p.length - 2; i++) for (let k = 0; k < 44; k++) {
      const t = k / 44,
        a = p[i - 1],
        b = p[i],
        c = p[i + 1],
        d = p[i + 2],
        q = (m, n, o, r) => .5 * (2 * n + (o - m) * t + (2 * m - 5 * n + 4 * o - r) * t * t + (3 * n - m - 3 * o + r) * t * t * t);
      pts.push({
        x: q(a.x, b.x, c.x, d.x),
        y: q(a.y, b.y, c.y, d.y)
      });
    }
    let L = 0;
    pts[0].s = 0;
    for (let i = 1; i < pts.length; i++) {
      L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      pts[i].s = L;
    }
    const at = s => {
      s = clamp(s, 0, L);
      let lo = 0,
        hi = pts.length - 1;
      while (hi - lo > 1) {
        const m = lo + hi >> 1;
        pts[m].s <= s ? lo = m : hi = m;
      }
      const a = pts[lo],
        b = pts[hi],
        f = (s - a.s) / Math.max(.001, b.s - a.s);
      const i0 = Math.max(0, lo - 3),
        i1 = Math.min(pts.length - 1, hi + 3);
      return {
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        a: Math.atan2(pts[i1].y - pts[i0].y, pts[i1].x - pts[i0].x)
      };
    };
    return {
      L,
      at
    };
  }
  // ── fire that writes: his own pictures of the two words, kept burning by a small program on the graphics card ──
  // asp: height for a width of 1. word: where the word stands in the picture (left, right). cx, cy: the middle of the word. s, h: how wide it may be on the screen
  const WORD = {
    en: {
      asp: 540 / 1616,
      word: [.05, .749],
      cx: .397,
      cy: .61,
      s: 1.336,
      h: 1.68,
      cut: .747
    },
    ar: {
      asp: 680 / 1616,
      word: [.334, .944],
      cx: .639,
      cy: .56,
      s: 1.494,
      h: 1.43,
      cut: .336
    },
    ben: {
      asp: 932 / 1536,
      word: [.013, .79],
      cx: .4,
      cy: .5,
      s: 1.19,
      h: 1.04,
      cut: .795
    },
    bar: {
      asp: 788 / 1536,
      word: [.15, .99],
      cx: .572,
      cy: .503,
      s: 1.13,
      h: 1.25,
      cut: .325,
      cut2: .15,
      cl: .472
    }
  };
  // TOP: free room above the word, where the flames rise
  const TOP = .13,
    FIRE = (() => {
      let o = null;
      return () => o || (o = (() => {
        const c = document.createElement("canvas"),
          g = c.getContext("webgl2", {
            premultipliedAlpha: true,
            preserveDrawingBuffer: true
          });
        if (!g) return null;
        const half = g.getExtension("EXT_color_buffer_float") || g.getExtension("EXT_color_buffer_half_float");
        const sh = (k, s) => {
          const x = g.createShader(k);
          g.shaderSource(x, s);
          g.compileShader(x);
          if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x));
          return x;
        };
        const NOISE = `precision highp float;varying vec2 p;uniform sampler2D M,Hm;uniform float t,dt,head,dir,end,tail,cut,cut2,cl,asp,R;
float h2(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
float fb(vec2 q){return n2(q)*.55+n2(q*2.1+7.)*.3+n2(q*4.3+3.)*.15;}
vec2 P(vec2 q){return vec2(q.x,(q.y*R-${TOP})/asp);}
vec4 C(vec2 q){return q.x<0.||q.x>1.||q.y<0.||q.y>1.?vec4(0.):texture2D(M,q);}
// how much of the word is alight here: lit where he has passed, the tail burns away after him, at the end all of it
float L(vec2 q,float heart){vec2 u=vec2(q.x,q.y*asp);float e=fb(u*vec2(24.,22.)+3.)*.8+.2*n2(u*60.+t),fx=q.x+(e-.5)*.16,l=dir>0.?smoothstep(head,head-.03,fx):smoothstep(1.-head,1.-head+.03,fx);
 float ct=q.y<cl?cut2:cut;float k=dir>0.?q.x-ct:ct-q.x,far=tail*(dir>0.?1.-ct:ct)*1.5;k+=(e-.5)*.05+.045*(1.-heart);l*=1.-smoothstep(0.,.03,k)*smoothstep(0.,.08,far-k)*step(.001,tail);
 return l*(1.-smoothstep(-.06,.05,end*1.15-e));}
float H0(vec4 c){return smoothstep(.55,1.,c.g/max(c.a,.05))*c.a;}
`;
        const prog = fs => {
          const P = g.createProgram();
          g.attachShader(P, sh(g.VERTEX_SHADER, "attribute vec2 a;varying vec2 p;uniform float flip;void main(){p=vec2(a.x*.5+.5,flip>.5?.5+a.y*.5:.5-a.y*.5);gl_Position=vec4(a,0.,1.);}"));
          g.attachShader(P, sh(g.FRAGMENT_SHADER, NOISE + fs));
          g.bindAttribLocation(P, 0, "a");
          g.linkProgram(P);
          const U = {};
          for (const n of ["t", "dt", "head", "dir", "end", "tail", "cut", "cut2", "cl", "asp", "R", "flip", "M", "Hm"]) U[n] = g.getUniformLocation(P, n);
          return {
            P,
            U
          };
        };
        // 1. the fire itself, a small simulation: heat is carried up by a turning wind, cools down, and the burning letters feed it again and again
        const SIM = prog(`void main(){vec2 u=vec2(p.x,p.y*R);float h=texture2D(Hm,p).r;
 float e=.012;vec2 w1=vec2(u.x*11.,u.y*9.+t*2.1),w2=vec2(u.x*30.,u.y*24.+t*5.2);
 vec2 curl=vec2(fb(w1+vec2(0.,e*9.))-fb(w1-vec2(0.,e*9.)),-(fb(w1+vec2(e*11.,0.))-fb(w1-vec2(e*11.,0.))))*1.25+vec2(n2(w2+vec2(0.,.4))-n2(w2-vec2(0.,.4)),-(n2(w2+vec2(.4,0.))-n2(w2-vec2(.4,0.))))*.10;
 vec2 v=curl*vec2(1.,.6)+vec2(-dir*.035,-(.09+.24*h));vec2 q=p-vec2(v.x,v.y/R)*dt;
 vec4 o=texture2D(Hm,q);float cool=.7+4.3*fb(vec2(u.x*30.,u.y*13.+t*3.4));h=o.r*(1.-.7*dt)-cool*dt*(.60+2.6*smoothstep(.25,1.,end));
 vec4 c=C(P(p));float heart=H0(c),pulse=smoothstep(.36,.68,fb(vec2(u.x*23.+t*.6,u.y*12.+t*3.6)));float s=smoothstep(.35,.85,c.a)*L(P(p),heart)*(.20+.80*pulse);
 h=max(h,s);gl_FragColor=vec4(clamp(h,0.,1.2),0.,0.,1.);}`);
        // 2. what is seen: the flames behind, and his picture of the letters in front, its own fire streaming upwards
        const SEE = prog(`void main(){vec2 q=P(p),u=vec2(p.x,p.y*R);float a=fb(vec2(u.x*17.,u.y*13.+t*2.6)),b=fb(vec2(u.x*43.+a*2.,u.y*29.+t*5.2));
 float h=texture2D(Hm,p).r;vec2 px=vec2(.0016,.0016/R);h=h*.5+.125*(texture2D(Hm,p+vec2(px.x,0.)).r+texture2D(Hm,p-vec2(px.x,0.)).r+texture2D(Hm,p+vec2(0.,px.y)).r+texture2D(Hm,p-vec2(0.,px.y)).r);
 float str=fb(vec2(u.x*62.+a*5.,u.y*15.+t*4.6)),f=h*(.52+.86*str);vec3 fc=mix(vec3(.30,.01,0.),vec3(.74,.07,.0),smoothstep(.05,.28,f));fc=mix(fc,vec3(.97,.27,.01),smoothstep(.26,.52,f));fc=mix(fc,vec3(1.,.56,.07),smoothstep(.52,.82,f));fc=mix(fc,vec3(1.,.84,.34),smoothstep(.84,1.08,f));float fa=smoothstep(.03,.42,f)*.94;
 float ph=t*1.25,p1=fract(ph),p2=fract(ph+.5),m=abs(1.-2.*p1);vec2 wob=vec2(a-.5,(b-.5)*1.3)*vec2(.019,.017/asp),st=vec2(dir*.010,.030/asp);
 vec4 c0=C(q+wob*.55),c1=C(q+st*(p1-.5)+wob),c2=C(q+st*(p2-.5)+wob+vec2(.004,0.));vec4 c=mix(c1,c2,m)*.66+c0*.34;float A=max(c0.a*.96,c.a),heart=H0(c0);
 vec3 col=c.rgb/max(c.a,.06);col*=.80+.62*b;col+=vec3(1.,.74,.26)*heart*smoothstep(.52,.78,fb(vec2(u.x*32.-t*1.1,u.y*24.+t*4.2)))*.55;col=min(col,vec3(1.));
 float l=L(q,heart),fx=p.x+(b-.5)*.12,fr=dir>0.?head-fx:fx-(1.-head),hot=exp(-max(fr,0.)*15.)*step(0.,fr);col=mix(col,vec3(1.,.94,.66),hot*.7);
 float al=smoothstep(.12,.7,A)*l;vec4 o=vec4(fc*fa,fa);o=vec4(col*al,al)+o*(1.-al);gl_FragColor=o;}`);
        g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
        g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
        g.enableVertexAttribArray(0);
        g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
        const T = {},
          PT = {},
          par = (x, m) => {
            for (const [a, b] of [[g.TEXTURE_MIN_FILTER, m || g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, a, b);
          };
        let B2 = [],
          sw = 0,
          shh = 0,
          flip = 0,
          left = 0;
        const mk = () => {
          const x = g.createTexture();
          g.bindTexture(g.TEXTURE_2D, x);
          if (half) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, sw, shh, 0, g.RGBA, g.HALF_FLOAT, null);else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, sw, shh, 0, g.RGBA, g.UNSIGNED_BYTE, null);
          par(x);
          const f = g.createFramebuffer();
          g.bindFramebuffer(g.FRAMEBUFFER, f);
          g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, x, 0);
          g.clearColor(0, 0, 0, 1);
          g.clear(g.COLOR_BUFFER_BIT);
          return {
            x,
            f
          };
        };
        const word = async n => {
          const R = WORD[n].asp + TOP;
          sw = Math.min(860, Math.round(innerWidth * 1.1));
          shh = Math.round(sw * R);
          for (const b of B2) {
            g.deleteTexture(b.x);
            g.deleteFramebuffer(b.f);
          }
          B2 = [mk(), mk()];
          flip = 0;
          left = 0;
          g.bindFramebuffer(g.FRAMEBUFFER, null);
          if (T[n]) return;
          const i = new Image();
          i.src = art("fire-" + n);
          await i.decode();
          const x = g.createTexture();
          g.bindTexture(g.TEXTURE_2D, x);
          g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, i);
          g.generateMipmap(g.TEXTURE_2D);
          par(x, g.LINEAR_MIPMAP_LINEAR);
          T[n] = x;
          // places on the letters, where embers rise and gold falls
          const W = 384,
            H = Math.round(W * WORD[n].asp),
            k = document.createElement("canvas");
          k.width = W;
          k.height = H;
          const y = k.getContext("2d");
          y.drawImage(i, 0, 0, W, H);
          const d = y.getImageData(0, 0, W, H).data,
            q = [],
            [a, b] = WORD[n].word;
          for (let j = 0; j < W * H; j++) {
            const x = j % W / W;
            if (d[j * 4 + 3] > 190 && x >= a && x <= b && !(WORD[n].cl && x < WORD[n].cut && j / W / H > WORD[n].cl)) q.push([x, Math.floor(j / W) / H]);
          }
          PT[n] = q;
        };
        const run = ({
          P,
          U
        }, n, o, dt, fl) => {
          g.useProgram(P);
          const v = {
            ...o,
            dt,
            cut: WORD[n].cut,
            cut2: WORD[n].cut2 ?? WORD[n].cut,
            cl: WORD[n].cl ?? -1,
            asp: WORD[n].asp,
            R: WORD[n].asp + TOP,
            flip: fl
          };
          for (const k in v) if (U[k]) g.uniform1f(U[k], v[k]);
          g.uniform1i(U.M, 0);
          g.uniform1i(U.Hm, 1);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, T[n]);
          g.activeTexture(g.TEXTURE1);
          g.bindTexture(g.TEXTURE_2D, B2[flip].x);
          g.activeTexture(g.TEXTURE0);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
        };
        return {
          c,
          word,
          PT,
          draw(n, w, o, dt) {
            left = Math.min(.07, left + dt);
            while (left >= 1 / 60) {
              left -= 1 / 60;
              g.bindFramebuffer(g.FRAMEBUFFER, B2[1 - flip].f);
              g.viewport(0, 0, sw, shh);
              run(SIM, n, {
                ...o,
                t: o.t - left
              }, 1 / 60, 1);
              flip = 1 - flip;
            }
            const h = Math.round(w * (WORD[n].asp + TOP));
            if (c.width !== w || c.height !== h) {
              c.width = w;
              c.height = h;
            }
            g.bindFramebuffer(g.FRAMEBUFFER, null);
            g.viewport(0, 0, w, h);
            g.clearColor(0, 0, 0, 0);
            g.clear(g.COLOR_BUFFER_BIT);
            run(SEE, n, o, 0, 0);
          }
        };
      })());
    })();
  // one star: his fire goes out. Dying embers and one feather fall from him
  async function ember() {
    if (flying || calm) return;
    await load();
    const el = phone() && !shut() ? SM : B,
      q = el.getBoundingClientRect(),
      k = q.width / 190,
      P = [],
      x = q.left + q.width / 2,
      y = q.top + q.height * .2;
    for (let i = 0; i < 20; i++) P.push({
      k: "coal" + (1 + i % 4),
      x: x + rnd(-34, 34) * k,
      y: y + rnd(-14, 20) * k,
      vx: rnd(-34, 34) * k,
      vy: rnd(-70, -8) * k,
      g: 210 * k,
      z: rnd(.07, .17) * Math.max(.6, k),
      r: rnd(0, 6),
      vr: rnd(-4, 4),
      l: -rnd(.35, .8),
      m: rnd(.9, 1.7)
    });
    P.push({
      k: "down1",
      x: x + 26 * k,
      y,
      vx: 20 * k,
      vy: -24 * k,
      g: 34 * k,
      z: .3 * Math.max(.6, k),
      r: .4,
      vr: .5,
      l: -.7,
      m: 3.4,
      s: 1
    });
    fall(P);
  }
  let fallNo = 0;
  function fall(P) {
    const no = ++fallNo,
      d = Math.min(devicePixelRatio || 1, 2),
      W = innerWidth,
      H = innerHeight;
    sky.width = W * d;
    sky.height = H * d;
    let a = performance.now();
    (function go(n) {
      const dt = clamp((n - a) / 1000, 0, .05);
      a = n;
      if (flying || no !== fallNo) return;
      cx.setTransform(d, 0, 0, d, 0, 0);
      cx.clearRect(0, 0, W, H);
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.l += dt;
        if (p.l < 0) continue;
        if (p.l > p.m) {
          P.splice(i, 1);
          continue;
        }
        p.vy += p.g * dt;
        p.vy *= Math.exp(-dt * (p.s ? 1.1 : .4));
        p.x += (p.vx + (p.s ? Math.sin(p.l * 2.6) * 46 : 0)) * dt;
        p.y += p.vy * dt;
        p.r += (p.s ? Math.cos(p.l * 2.6) * .9 : p.vr) * dt;
        const im = IM[p.k],
          f = p.l / p.m,
          al = f > .65 ? 1 - (f - .65) / .35 : 1;
        cx.save();
        cx.translate(p.x, p.y);
        cx.rotate(p.r);
        cx.globalAlpha = al;
        let c = 1;
        if (p.gold) {
          p.sp += p.vs * dt;
          c = Math.cos(p.sp);
          cx.scale(c, 1);
        }
        cx.drawImage(im, -im.width * p.z / 2, -im.height * p.z / 2, im.width * p.z, im.height * p.z);
        if (p.gold && Math.abs(c) > .72) {
          cx.globalAlpha = al * (Math.abs(c) - .72) / .28;
          cx.drawImage(IM[p.k + "*"], -im.width * p.z / 2, -im.height * p.z / 2, im.width * p.z, im.height * p.z);
        }
        cx.restore();
      }
      if (P.length && !dead) requestAnimationFrame(go);else cx.clearRect(0, 0, W, H);
    })(a);
  }
  function loopRoute(x0, y0, Wd, H, side) {
    const v = y0 < H * .4 ? 1 : -1,
      s = -side,
      w = Math.min(Wd * .3, 330),
      h = H * .4,
      q = (a, b) => [x0 + s * a * w, y0 + v * b * h];
    return [[x0, y0 - v * 2], [x0, y0], q(.05, .55), q(.42, 1.02), q(.98, .86), q(1.05, .42), q(.62, .2), q(.22, .5), q(.1, .8), q(-.02, .5), [x0, y0], [x0, y0 - v * 4]];
  }
  // the last star pressed wins: a flight in the air stops at once
  let flyNo = 0,
    flyHome = null;
  function stopFly() {
    flyNo++;
    if (!flying) return;
    flying = false;
    flyHome && flyHome.classList.remove("away", "star");
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, sky.width, sky.height);
    G.show = null;
  }
  async function fly(freeze, small, bw) {
    if (calm) return;
    stopFly();
    const no = flyNo;
    flying = true;
    HI.classList.remove("on");
    const ar = bw ? bw === "bar" : box.dir === "rtl",
      wd = bw || (ar ? "ar" : "en"),
      FX0 = small ? null : FIRE();
    await Promise.all([load(), FX0 && FX0.word(wd)]);
    if (no !== flyNo) return;
    HI.classList.remove("on");
    const home = phone() && !$("shade").hidden ? root.querySelector(".bird.small") : B,
      rc = home.getBoundingClientRect(),
      x0 = rc.left + rc.width / 2,
      y0 = rc.top + rc.height / 2,
      Wd = innerWidth,
      H = innerHeight,
      side = x0 > Wd / 2 ? 1 : -1,
      dpr = Math.min(devicePixelRatio || 1, 2);
    sky.width = Wd * dpr;
    sky.height = H * dpr;
    const FI = small ? null : FX0,
      wdir = ar ? -1 : 1,
      first = side > 0 === ar,
      R = route(x0, y0, Wd, H, side, first, small),
      WD = WORD[wd],
      tw = Math.min(Wd * WD.s, H * WD.h, 1580),
      rh = tw * WD.asp,
      tl = Wd / 2 - tw * WD.cx,
      tt = H * (phone() ? .42 : .45) - rh * WD.cy,
      pts = FI ? FI.PT[wd] : [],
      big = clamp(Wd * .3, 210, 440) * (small ? .62 : 1),
      D = small ? 2.5 : phone() ? 4.9 : 5.6,
      P = [];
    let glideNow = false,
      t = 0,
      ph = 0,
      due = {
        dust: 0,
        gold: 0,
        coal: 0,
        flame: 0,
        down: 0
      },
      landed = false,
      head = 0,
      wrote = 0,
      gone = 0,
      seen = 0,
      end = 0,
      tail = 0,
      rl = 1,
      dark = 0,
      FX = [];
    mood("happy");
    flyHome = home;
    setTimeout(() => {
      if (no === flyNo && flying) home.classList.add("away");
    }, 60);
    const add = (k, x, y, vx, vy, o = {}) => P.push({
      k,
      x,
      y,
      vx,
      vy,
      r: rnd(0, 6.3),
      vr: rnd(-5, 5),
      sp: rnd(0, 6.3),
      vs: rnd(4, 11),
      z: 1,
      life: 0,
      max: rnd(1.3, 2.9),
      ...o
    });
    const burst = (n, x, y) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 6.3),
          v = rnd(60, 330);
        add("gold" + (1 + Math.floor(rnd(0, 8))), x, y, Math.cos(a) * v, Math.sin(a) * v - 120, {
          z: rnd(.16, .42)
        });
        if (i % 2) add("dust", x, y, Math.cos(a) * v * 1.3, Math.sin(a) * v * 1.3 - 120, {
          z: rnd(1.4, 3.6),
          max: rnd(.8, 1.9)
        });
      }
    };
    burst(22, x0, y0);
    const pos = t => {
      const u = clamp(t / D, 0, 1);
      return R.L * (u < .12 ? u * u / .24 / .94 * 1 : (u - .06) / .94);
    };
    function step(dt) {
      t += dt;
      const s = pos(t),
        q = R.at(s),
        v = (pos(t + .016) - s) / .016,
        u = clamp(t / D, 0, 1);
      const size = big * (u < .16 ? .28 + .72 * (u / .16) : u > .86 ? 1.18 - .98 * ((u - .86) / .14) : 1 + .18 * clamp((u - .4) / .2, 0, 1));
      const glide = u > .2 && u < .3 || u > .62 && u < .68;
      glideNow = glide;
      ph += dt * (glide ? 2.2 : 12.5);
      if (u < 1) {
        const bx = q.x - Math.cos(q.a) * size * .42,
          by = q.y - Math.sin(q.a) * size * .42,
          on = (k, rate, fn) => {
            due[k] += rate * dt * (size / big);
            while (due[k] > 1) {
              due[k]--;
              fn();
            }
          };
        const vx = -Math.cos(q.a) * v,
          vy = -Math.sin(q.a) * v,
          j = () => rnd(-.2, .2) * size;
        on("dust", 190, () => add("dust", bx + j(), by + j(), vx * -.12 + rnd(-60, 60), vy * -.12 + rnd(-60, 50), {
          z: rnd(1.3, 3.8),
          max: rnd(.9, 2.4)
        }));
        on("gold", 58, () => add("gold" + (1 + Math.floor(rnd(0, 8))), bx + j(), by + j(), vx * -.14 + rnd(-70, 70), vy * -.14 + rnd(-90, 40), {
          z: rnd(.14, .46) * (phone() ? .75 : 1)
        }));
        on("coal", 5, () => add("coal" + (1 + Math.floor(rnd(0, 4))), bx + j(), by + j(), vx * -.1 + rnd(-40, 40), rnd(-60, 20), {
          z: rnd(.09, .2),
          max: rnd(.9, 1.7)
        }));
        on("flame", 15, () => add("flame" + (1 + Math.floor(rnd(0, 4))), bx + j() * .6, by + j() * .6, vx * -.2, vy * -.2 - 40, {
          z: rnd(.25, .6) * (size / big),
          max: rnd(.3, .6),
          r: q.a + Math.PI / 2 * (Math.cos(q.a) < 0 ? 1 : -1) + rnd(-.5, .5),
          vr: rnd(-1, 1)
        }));
        on("down", 2.1, () => add("down" + (1 + Math.floor(rnd(0, 3))), bx + j(), by + j(), vx * -.06 + rnd(-30, 30), rnd(-40, 10), {
          z: rnd(.26, .44) * (phone() ? .75 : 1),
          max: rnd(2.4, 3.6),
          vr: rnd(-1.2, 1.2),
          vs: rnd(1.2, 2.4)
        }));
      } else if (!landed) {
        landed = true;
        burst(16, x0, y0);
        home.classList.remove("away");
        home.classList.add("star");
        if (small) {
          burst(26, x0, y0);
          mood("wait");
          feel("star4", 4.2);
          talk(...T().line[4], 4400);
          G.voice = null;
        } else if (bw) {
          mood("wait");
          show("q15" + MIR(), 2.6);
        } else {
          mood("happy", 3200);
          show("med", 3);
        }
        G.land = 0;
      }
      // the word: it is lit where he passes, burns, and falls down as gold
      const near = !small && u < 1 && Math.cos(q.a) * wdir > .35 && Math.abs(q.y - H * .44) < H * .13 && (first ? u < .6 : u > .4);
      if (near) head = Math.max(head, clamp((wdir > 0 ? q.x - size * .3 - tl : tl + tw - q.x - size * .3) / tw, 0, 1.1));else if (head > .2) head = Math.min(1.1, head + dt * .9);
      const at = () => {
        for (let i = 0; i < 6; i++) {
          const k = pts[Math.floor(Math.random() * pts.length)];
          if (k && (wdir > 0 ? k[0] < head : 1 - k[0] < head)) return [tl + k[0] * tw, tt + k[1] * rh];
        }
        return null;
      };
      if (head > .02 && head < 1.05 && near) for (let i = 0; i < 2; i++) {
        const f = clamp(head + rnd(-.02, .05), 0, 1),
          k = pts.filter(k => Math.abs((wdir > 0 ? k[0] : 1 - k[0]) - f) < .02),
          z = k[Math.floor(Math.random() * k.length)];
        if (z) FX.push({
          x0: q.x - Math.cos(q.a) * size * .2,
          y0: q.y,
          x1: tl + z[0] * tw,
          y1: tt + z[1] * rh,
          l: 0,
          m: rnd(.16, .3),
          k: "flame" + (1 + Math.floor(rnd(0, 4))),
          z: rnd(.35, .7) * (tw / 900),
          r: rnd(0, 6.3)
        });
      }
      if (head > .1 && end < .75) {
        due.rise = (due.rise || 0) + dt * 64 * (tw / 900 + .3);
        while (due.rise > 1) {
          due.rise--;
          const k = at(),
            em = Math.random() < .3;
          if (k) add(em ? "flame" + (1 + Math.floor(rnd(0, 4))) : "dust", k[0], k[1] - (em ? tw * .03 : 0), rnd(-22, 22), rnd(-190, -70), {
            z: em ? rnd(.14, .34) * (tw / 1100) : rnd(1.2, 2.8),
            max: em ? rnd(.35, .7) : rnd(.8, 1.9),
            up: 1,
            ...(em ? {
              r: rnd(-.3, .3),
              vr: rnd(-1, 1)
            } : {})
          });
        }
      }
      if (head >= 1.05) wrote += dt;
      if (wrote > .15) tail = Math.min(1, tail + dt / .95);
      rl += ((near ? .42 : 1) - rl) * (1 - Math.exp(-dt * 5));
      if (wrote > 2.5 && landed) {
        end = Math.min(1, end + dt / 1.15);
        due.fall = (due.fall || 0) + dt * (end < .9 ? 130 : 0);
        while (due.fall > 1) {
          due.fall--;
          const k = at();
          if (k) add("gold" + (1 + Math.floor(rnd(0, 8))), k[0], k[1], rnd(-50, 50), rnd(-90, 10), {
            z: rnd(.12, .36) * (tw / 900 + .2),
            max: rnd(1, 2.1)
          });
        }
      }
      dark += ((!small && t > .35 && (end < 1 || gone < .3) ? 1 : 0) - dark) * (1 - Math.exp(-dt * (end < 1 ? 4 : 3.2)));
      for (let i = FX.length - 1; i >= 0; i--) {
        FX[i].l += dt;
        if (FX[i].l > FX[i].m) FX.splice(i, 1);
      }
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.life += dt;
        if (p.life > p.max || p.y > H + 60) {
          P.splice(i, 1);
          continue;
        }
        const g = p.up ? -60 : p.k === "dust" ? 70 : p.k[0] === "f" ? -130 : p.k[0] === "d" ? 46 : 150,
          dr = Math.exp(-dt * (p.k[0] === "d" && p.k !== "dust" ? 1.5 : 1.1));
        p.vx *= dr;
        p.vy = p.vy * dr + g * dt;
        p.x += p.vx * dt + Math.sin(p.sp + p.life * 3) * (p.k[0] === "g" || p.k[0] === "d" ? 26 : 0) * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        p.sp += p.vs * dt;
      }
      draw(q, s, size, u);
    }
    function draw(q, s, size, u) {
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, Wd, H);
      if (dark > .004) {
        cx.fillStyle = `rgba(20,9,5,${(dark * .74).toFixed(3)})`;
        cx.fillRect(0, 0, Wd, H);
      }
      if (FI && head > .01 && (end < 1 || (gone += t - seen) < .75)) {
        FI.draw(wd, Math.min(1616, Math.round(tw * dpr)), {
          t,
          head,
          dir: wdir,
          end: Math.min(end, .999),
          tail
        }, t - seen);
        seen = t;
        cx.drawImage(FI.c, tl, tt - tw * TOP, tw, rh + tw * TOP);
      }
      for (const f of FX) {
        const a = f.l / f.m,
          e = 1 - (1 - a) * (1 - a),
          im = IM[f.k],
          x = f.x0 + (f.x1 - f.x0) * e,
          y = f.y0 + (f.y1 - f.y0) * e - Math.sin(a * Math.PI) * 18,
          z = f.z * (1.25 - a * .6);
        cx.save();
        cx.translate(x, y);
        cx.rotate(Math.atan2(f.y1 - f.y0, f.x1 - f.x0) + Math.PI / 2);
        cx.globalAlpha = a < .15 ? a / .15 : 1 - a * .35;
        cx.drawImage(im, -im.width * z / 2, -im.height * z / 2, im.width * z, im.height * z);
        cx.restore();
      }
      const part = front => {
        for (const p of P) {
          const f = p.life / p.max,
            al = f < .08 ? f / .08 : f > .6 ? 1 - (f - .6) / .4 : 1;
          if (p.k[0] === "f" === front) continue;
          cx.save();
          cx.translate(p.x, p.y);
          cx.globalAlpha = al;
          if (p.k === "dust") {
            const gl = .55 + .45 * Math.sin(p.sp * 2.2);
            cx.rotate(p.r);
            cx.fillStyle = gl > .86 ? "#fff0b8" : gl > .45 ? "#e6ab3a" : "#b8791c";
            cx.fillRect(-p.z / 2, -p.z / 2, p.z, p.z * (.35 + .65 * Math.abs(gl)));
          } else {
            const im = IM[p.k],
              w = im.width * p.z * (p.k[0] === "f" ? 1 - f * .4 : 1),
              h = im.height * p.z * (p.k[0] === "f" ? 1 - f * .3 : 1);
            cx.rotate(p.r);
            let sx = 1;
            if (p.k[0] === "g" || p.k[0] === "d") {
              sx = Math.cos(p.sp);
              if (p.k[0] === "d") sx = .72 + .28 * sx;
              cx.scale(sx, 1);
            }
            cx.drawImage(im, -w / 2, -h / 2, w, h);
            if (p.k[0] === "g" && Math.abs(sx) > .72) {
              cx.globalAlpha = al * (Math.abs(sx) - .72) / .28;
              cx.drawImage(IM[p.k + "*"], -w / 2, -h / 2, w, h);
            }
          }
          cx.restore();
        }
      };
      part(true);
      if (u < 1) {
        const N = 130,
          rib = IM.ribbon,
          Lr = size * 2.35 * rl * (u > .88 ? 1 - (u - .88) / .12 : 1),
          hr = size * .5,
          sw = rib.width / N,
          fade = u > .93 ? 1 - (u - .93) / .07 : 1;
        for (let i = N - 1; i >= 0; i--) {
          const k = (i + .5) / N,
            d = s - size * .2 - k * Lr;
          if (d < 4) continue;
          const p = R.at(d - size * .2),
            fl = Math.cos(p.a) < 0 ? -1 : 1,
            wob = Math.sin(k * 11 - t * 15) * size * .028 * k * 2 + Math.sin(k * 23 - t * 27) * size * .008,
            ht = hr * (1 + .1 * Math.sin(k * 17 - t * 22));
          cx.save();
          cx.translate(p.x - Math.sin(p.a) * wob, p.y + Math.cos(p.a) * wob);
          cx.rotate(p.a);
          cx.scale(1, fl);
          cx.globalAlpha = fade * clamp((d - 4) / 40, 0, 1);
          const pn = R.at(Math.max(0, d - Lr / N)),
            turn = Math.abs(Math.atan2(Math.sin(p.a - pn.a), Math.cos(p.a - pn.a))),
            dw = Lr / N + 1.1 + Math.min(turn, .075) * ht * .6,
            sx = (1 - k) * rib.width - sw / 2;
          cx.drawImage(rib, Math.max(0, sx), 0, Math.min(sw + 1, rib.width - sx), rib.height, -dw / 2, -ht * .52, dw, ht);
          cx.restore();
        }
        // his own drawings of the flight: up from his place, wings beating, a glide, a dive, and the landing with his feet forward
        const dx = Math.cos(q.a),
          dy = Math.sin(q.a),
          lf = dx < 0,
          sk = size / 500 * 1.16,
          F = (ph % 4 + 4) % 4,
          i0 = Math.floor(F),
          fr = F - i0;
        let S = [["f" + (i0 + 1), 1]],
          up = false;
        if (fr > .62) S = [["f" + (i0 + 1), 1 - Math.pow((fr - .62) / .38, 2)], ["f" + ((i0 + 1) % 4 + 1), 1 - Math.pow(1 - (fr - .62) / .38, 2)]];
        if (u < .07 || Math.abs(dx) < .3 && dy < 0) {
          S = [["tw", 1]];
          up = true;
        } else if (u > .93) {
          S = [["br", 1]];
          up = true;
        } else if (dy > .62) S = [["dv", 1]];else if (glideNow) S = [["gl", 1]];
        const an = up ? clamp(dx * .2, -.2, .2) : (() => {
            const g = lf ? Math.PI - q.a : q.a,
              a = Math.atan2(Math.sin(g), Math.cos(g));
            return S[0][0] === "dv" ? a - .62 : clamp(a, -1, .7) * .85;
          })(),
          bob = up ? 0 : Math.sin((F - .6) / 4 * 6.283) * size * .03;
        cx.save();
        cx.translate(q.x, q.y + bob);
        if (lf) cx.scale(-1, 1);
        cx.rotate(up && lf ? -an : an);
        const f0 = u > .955 ? 1 - (u - .955) / .045 : 1;
        for (const [n, al] of S) {
          const im = IM["s-" + n],
            o = SPR[n];
          cx.globalAlpha = f0 * al;
          cx.drawImage(im, -o[0] * sk, -o[1] * sk, im.width * sk, im.height * sk);
        }
        cx.restore();
      }
      part(false);
    }
    if (freeze !== undefined) {
      for (let k = 0; k < freeze * 60; k++) step(1 / 60);
      return;
    }
    let last = performance.now();
    (function loop(n) {
      if (no !== flyNo) return;
      const dt = clamp((n - last) / 1000, 0, .05);
      last = n;
      step(dt || .001);
      if (t < D || P.length || head > .01 && (end < 1 || gone < .75) || dark > .01) !dead && requestAnimationFrame(loop);else {
        cx.clearRect(0, 0, Wd, H);
        home.classList.remove("star");
        flying = false;
      }
    })(last);
  }
  // ── a birthday ──
  // he walks in with a cake, nearly drops it, puts it down, jumps up and lights the three candles with his own fire, and sings. The person presses the candles: he blows them out with him, flies, and his fire writes the words.
  // Then he eats the cake, says it was not him, and gives a gift to make up for it. A party hat is inside, and it lands on his own head
  const CK = $("cake"),
    KC = CK.querySelector("canvas"),
    kc = KC.getContext("2d"),
    KB = CK.querySelector("button");
  // everything in the dots of his body drawings. off: how far beside him, floor: the lower edge of the plate, z: one dot of the cake picture (315 x 322, middle of the plate 157.5, its edge 315)
  const CAKE = {
    off: 158,
    floor: 326,
    z: 140 / 276,
    wick: [[-15.6, 141], [1.9, 147], [19.4, 140.5]],
    hand: [63, -82]
  };
  // it stands on the free side, on the white page: left of him on a laptop, right of him on a phone. His party drawings look to the right, "~" turns them round
  const DR = () => LEFT ? 1 : -1,
    MIR = () => LEFT ? "" : "~",
    U = () => B.offsetWidth / 290,
    wickAt = i => [DR() * (CAKE.off - CAKE.wick[i][0]), CAKE.floor - CAKE.wick[i][1]];
  // ── the morning. Once a day, the first time a person opens Phoenix, he walks in with the papers, his hair not combed yet, and says what changed since yesterday. Nobody has to ask ──
  const NW = $("news");
  async function morn(first) {
    const b = MN = {
        t: 0,
        q: [],
        busy: true,
        walk: null
      },
      N = NEWS,
      at = (s, f) => b.q.push([s, f]);
    shutNews();
    clearTimeout(talkT);
    HI.classList.remove("on");
    G.ln = KNOWN || "ar";
    G.gr = null;
    G.show = null;
    G.act = null;
    G.offer = null;
    G.tease = 0;
    G.peek = null;
    G.peck = null;
    G.quiet = 0;
    const words = () => talk(byLang(PART().ar + " يا {n}!", PART().en + ", {n}!"), byLang(START.news.count.ar, START.news.count.en), N.length ? 6500 : 5200);
    b.words = words;
    if (calm) {
      b.busy = false;
      if (N.length) news();
      words();
      return;
    }
    const far = () => {
      const r = B.offsetLeft + B.offsetWidth / 2,
        o = B.offsetWidth * .66;
      return LEFT ? -(r + o) : APP.clientWidth - r + o;
    };
    if (first) {
      G.x = far();
      G.hop = null;
    }
    await GLR.ready;
    if (MN !== b) return;
    const come = () => {
      if (MN !== b) return;
      const x = G.x = far();
      G.y = 0;
      b.t = 0;
      b.walk = [x, 0, 1.25];
      b.w = 0;
      if (N.length) show(LEFT ? "st~" : "st", 9);
      at(1.27, () => {
        G.show = null;
        G.vs = -3.4;
        feel("wake", 1.5);
      });
      if (N.length) at(1.6, news);
      at(2.75, () => {
        G.act = null;
        words();
        G.wave = 1.5;
      });
      if (N.length) at(4.3, () => {
        if (!NW.hidden) {
          G.point = {
            p: "pu",
            till: G.clock + 1.7
          };
          G.eyesTo = {
            x: -.25 * DR0(),
            y: -1,
            till: G.clock + 1.7
          };
        }
      });else at(5.2, () => feel("whistle", 2.4));
      at(4.4, () => {
        b.busy = false;
      });
    };
    if (first) come();else hop(far(), 0, {
      arc: 26,
      d: .42,
      then: come
    });
  }
  const DR0 = () => LEFT ? -1 : 1;
  function mornStep(dt) {
    const b = MN;
    b.t += dt;
    while (MN === b && b.q.length && b.q[0][0] <= b.t) b.q.shift()[1]();
    if (MN !== b || !b.walk) return;
    const [x, y, d] = b.walk;
    b.w += dt;
    const u = Math.min(1, b.w / d),
      st = b.w * 11.5;
    G.x = lerp(x, y, u * (2 - u));
    G.y = -Math.abs(Math.sin(st)) * 7;
    G.rot = Math.sin(st) * 3.2;
    G.quiet = 0;
    if (u === 1) {
      b.walk = null;
      G.x = y;
      G.y = 0;
    }
  }
  // the card: three lines at most, and each one opens its own answer
  function news() {
    const ar = LN() === "ar",
      N = NEWS,
      w = ar ? "ar" : "en";
    if (!N.length) return;
    NW.hidden = false;
    NW.dir = ar ? "rtl" : "ltr";
    NW.lang = ar ? "ar" : "en";
    NW.setAttribute("aria-label", ar ? "أخبار الصبح" : "Morning news");
    NW.innerHTML = you(`<header><h2>${esc(ar ? START.news.title.ar : START.news.title.en)}</h2><button class="lg" data-lang="${ar ? "en" : "ar"}" lang="${ar ? "en" : "ar"}">${ar ? "English" : "عربي"}</button><button class="clear" data-shut="1" aria-label="${ar ? "{اقفل|اقفلي}" : "Close"}">${ic("x")}</button></header>` + N.map((n, i) => `<button class="row" data-news="${esc(n.id)}" style="animation-delay:${(.12 + i * .16).toFixed(2)}s">${ic(Q[n.id]?.i || "history")}<span class="t">${esc(n[w][0])}<small>${esc(n[w][1])}</small></span>${ic(ar ? "arrow-left" : "arrow-right", "go")}</button>`).join(""));
  }
  function shutNews() {
    NW.hidden = true;
    NW.innerHTML = "";
    if (MN && G.point) G.point = null;
  }
  NW.onclick = e => {
    const t = e.target.closest("button");
    if (!t) return;
    const ar = LN() === "ar";
    if (t.dataset.lang) {
      KNOWN = G.ln = t.dataset.lang;
      news();
      NW.querySelector(".lg").focus({
        preventScroll: true
      });
      MN && MN.words && MN.words();
      return;
    }
    if (t.dataset.shut) {
      shutNews();
      MN = null;
      G.wave = 1.5;
      feel("smile", .01);
      talk(ar ? "يومك حلو يا {n}!" : "Have a good day, {n}!", ar ? "أنا هنا لو {احتجتني|احتجتيني}." : "I am here if you need me.", 3600);
      return;
    }
    const id = t.dataset.news;
    MN = null;
    G.show = null;
    G.act = null;
    open(true);
    const o = Q[id];
    inp.value = ar ? o.ar : o.t;
    inp.dir = "auto";
    fit();
    ask(id, ar);
  };
  // the mouse on a line: he shows what it is about
  let onLine = null;
  NW.addEventListener("pointerover", e => {
    const t = e.target.closest("[data-news]");
    if (!t || t === onLine || e.pointerType === "touch" || MN && MN.busy) return;
    onLine = t;
    const n = NEWS.find(x => x.id === t.dataset.news);
    G.point = null;
    feel("smile", 1.7);
    if (n && n.show) show(n.show, 1.5);
    G.eyesTo = {
      x: -.3 * DR0(),
      y: -1,
      till: G.clock + .7
    };
  });
  NW.addEventListener("pointerleave", () => {
    onLine = null;
  });
  on(document, "keydown", e => {
    if (e.key === "Escape" && !NW.hidden && shut() && !e.defaultPrevented) {
      e.stopImmediatePropagation();
      NW.querySelector("[data-shut]").click();
    }
  }, true);
  let BDAY = false;
  const later = (s, f) => {
      BD.q.push([BD.t + s, f]);
      BD.q.sort((a, b) => a[0] - b[0]);
    },
    pose = (p, s) => show(p + MIR(), s);
  function dayOn(on, first) {
    BDAY = on;
    G.hat = 0;
    if (!on) {
      BD && hello(false);
      BD = null;
      G.show = null;
      CK.hidden = true;
      if (!calm && !G.hop) hop(0, 0);
      return;
    }
    if (!shut()) open(false);
    party(first);
  }
  // the new year: the same gift, with no cake before it. He walks in holding it, puts it down, wishes the person a happy new year, and the hat inside lands on his own head
  function yearOn() {
    G.hat = 0;
    party(true, START.newYear);
  }
  // one thing at a time: the morning's news waits for his gift
  function newsNow() {
    if (dead || BD || MN || !shut() || held || flying || G.drop || G.hop || !START.news.show || !once("news")) return;
    api.seen("news").catch(() => {});
    morn(false);
  }
  function arm(n) {
    KB.hidden = !n;
    if (n) KB.setAttribute("aria-label", n === "gift" ? byLang("افتح الهدية", "Open the gift") : byLang("اطفي الشمع", "Blow out the candles"));
  }
  async function party(first, ny = 0) {
    const b = BD = {
      ny,
      st: "wait",
      t: 0,
      busy: true,
      q: [],
      sm: [],
      cr: [],
      fl: [0, 0, 0],
      on: [0, 0, 0],
      n: 0,
      mv: 0,
      al: 1,
      sh: 0,
      lean: 0
    };
    CK.hidden = true;
    arm();
    G.show = null;
    G.walk = null;
    if (!first) hello(false);
    G.tease = 0;
    G.offer = null;
    G.peek = null;
    const far = () => {
      const r = B.offsetLeft + B.offsetWidth / 2,
        o = B.offsetWidth * .66;
      return LEFT ? -(r + o) : APP.clientWidth - r + o;
    };
    if (first && !calm) {
      G.x = far();
      G.hop = null;
    }
    await Promise.all([load(), GLR.ready]);
    if (BD !== b) return;
    CK.hidden = false;
    if (calm && ny) {
      b.st = "gift";
      b.mv = 1;
      b.busy = false;
      arm("gift");
      cake();
      greet();
      // left alone it opens by itself here too: his news and the bell wait for it
      setTimeout(() => !dead && BD === b && unwrap(), 20000);
      return;
    }
    if (calm) {
      b.st = "lit";
      b.on = [1, 1, 1];
      b.fl = [1, 1, 1];
      b.mv = 1;
      b.busy = false;
      arm("candle");
      cake();
      greet();
      return;
    }
    const carry = () => {
      const x = G.x = far();
      G.y = 0;
      b.st = "carry";
      if (ny) {
        b.walk = [x, 0, 1.6];
        b.w = 0;
        pose("q16", 99);
        later(2.5, () => {
          b.st = "gdrop";
          b.mv = 0;
          G.show = null;
        });
        return;
      }
      b.walk = [x, x * .14, 1.45];
      b.w = 0;
      pose("q1", 99);
      // oh no
      later(1.45, () => {
        pose("q2", .75);
        b.tip = .7;
      });
      later(2.2, () => pose("q3", .85));
      later(3.05, () => {
        pose("q1", 99);
        b.walk = [G.x, 0, .55];
        b.w = 0;
      });
      later(3.6, () => {
        pose("q4", 1);
        G.vs = -2.5;
      });
      later(4.65, () => {
        b.st = "drop";
        b.mv = 0;
        G.show = null;
      });
    };
    if (first) carry();else hop(far(), 0, {
      arc: 30,
      d: .55,
      then: () => BD === b && carry()
    });
  }
  // up in the air, and the point of his flame passes over the candles, the near one first
  function light() {
    const b = BD,
      k = U(),
      at = i => {
        const w = wickAt(i);
        return [(w[0] - DR() * 106) * k, (w[1] - 303) * k];
      },
      A = at(2),
      Z = at(0);
    hop(A[0], A[1], {
      arc: 0,
      d: .46,
      p: "q5" + MIR(),
      then: () => {
        if (BD !== b) return;
        pose("q6", 1.1);
        b.hov = {
          t: 0,
          A,
          Z
        };
      }
    });
  }
  function greet() {
    hello(true);
    if (!calm) {
      if (!Math.floor((BD.sang || 0) % 2)) pose("q8", 1.5);
      BD.sang = (BD.sang || 0) + 1;
    }
    talkT = setTimeout(() => {
      if (!G.tease && !G.offer) hello(false);
    }, 6500);
  }
  const WISH = {
    ar: ["كل سنة {وإنت طيب|وإنتي طيبة} يا {n}!", "{اضغط|اضغطي} على الشمع نطفيه\u00a0سوا."],
    en: ["Happy birthday, {n}!", "Press the candles to blow them out."]
  };
  const NY_WISH = {
      ar: ["كل سنة {وإنت طيب|وإنتي طيبة} يا {n}!", "الهدية دي {ليك|ليكي}، {اضغط|اضغطي} عليها\u00a0{وافتحها|وافتحيها}."],
      en: ["Happy New Year, {n}!", "This gift is for you. Press it to open it."]
    },
    NY_HAT = {
      ar: [`${START.newYear} الحلوة {ليك|ليكي} يا {n}!`, "والطاقية ليا\u00a0أنا."],
      en: [`A good ${START.newYear} for you, {n}!`, "And the hat is for me."]
    };
  const hooray = () => talk(byLang("عقبال 100 سنة يا {n}!", "Many happy returns, {n}!"), byLang("{اتمنيت|اتمنيتي} أمنية؟", "Did you make a wish?"), 4200);
  KB.onclick = () => {
    const b = BD;
    if (!b) return;
    if (b.st === "gift") return unwrap();
    if (b.st !== "lit") return;
    b.st = "out";
    arm();
    G.ln = G.ln || "ar";
    if (calm) {
      b.on = b.fl = [0, 0, 0];
      cake();
      show("q12", 2.6);
      hooray();
      setTimeout(() => {
        if (BD === b) dayOn(false);
      }, 5000);
      return;
    }
    clearTimeout(talkT);
    HI.classList.remove("on");
    b.busy = true;
    G.voice = null;
    pose("q9", .6);
    G.vs = 3;
    const k = U();
    later(.5, () => hop(DR() * 26 * k, -40 * k, {
      arc: 0,
      d: .2,
      p: "q10" + MIR(),
      then: () => pose("q10", .62)
    }));
    [2, 1, 0].forEach((i, n) => later(.72 + n * .13, () => {
      b.on[i] = 0;
      b.lean = 1;
      b.sm.push({
        i,
        left: 1.3,
        due: 0,
        p: []
      });
    }));
    later(1.4, () => hop(0, 0, {
      arc: 0,
      d: .24,
      p: "q10" + MIR(),
      then: () => pose("q11", 1.05)
    }));
    later(2.75, () => {
      hop(0, 0, {
        arc: 78,
        d: .72,
        p: "q12" + MIR(),
        then: () => {
          if (BD !== b) return;
          b.flew = 1;
          fly(undefined, false, LN() === "ar" ? "bar" : "ben");
        }
      });
    });
  };
  const crumbs = (x, y, n) => {
    for (let i = 0; i < n; i++) BD.cr.push({
      x: x + rnd(-8, 8),
      y: y + rnd(-12, 12),
      vx: rnd(-90, 90),
      vy: rnd(-190, -40),
      z: rnd(1.6, 4.2),
      r: rnd(0, 6),
      c: ["#e8ab4c", "#fbe3b2", "#c22b22", "#e8762a"][i % 4],
      l: 0,
      m: 1.7
    });
  };
  function eat() {
    const b = BD;
    if (!b) return;
    if (flying || G.hop) {
      later(1, eat);
      return;
    }
    clearTimeout(talkT);
    HI.classList.remove("on");
    b.busy = true;
    const k = U(),
      d = DR();
    // is anybody looking?
    feel("suspect", 1.7);
    G.eyesTo = {
      x: -1,
      y: 0,
      till: G.clock + .8
    };
    later(.8, () => {
      G.eyesTo = {
        x: 1,
        y: 0,
        till: G.clock + .8
      };
    });
    later(1.6, () => {
      b.st = "eat";
      b.n = 1;
      for (let i = 0; i < 3; i++) {
        const w = wickAt(i);
        b.cr.push({
          im: "candle",
          x: w[0],
          y: w[1] - 316 + 20,
          vx: d * rnd(30, 150) - d * i * 30,
          vy: rnd(-430, -330),
          r: 0,
          vr: d * rnd(5, 9),
          l: 0,
          m: 1.5
        });
      }
    });
    later(1.95, () => hop(d * 50 * k, 0, {
      arc: 22,
      d: .32
    }));
    for (let i = 0; i < 4; i++) {
      later(2.3 + i * .5, () => pose("q5", .24));
      later(2.54 + i * .5, () => {
        pose("q10", .27);
        b.n = 2 + i;
        G.vs = -3.2;
        crumbs(d * (CAKE.off - 40 + i * 14), -78 + i * 14, 11);
      });
    }
    later(4.4, () => hop(0, 0, {
      arc: 30,
      d: .42,
      then: () => pose("q13", 3)
    }));
    later(5.3, () => {
      talk(byLang("مين أكل التورتة؟", "Who ate the cake?"), byLang("مش أنا يا {n}.", "It was not me, {n}."), 3000);
      G.voice = null;
    });
    later(8, () => {
      pose("q14", 2.3);
      b.gone = 1;
    });
    later(10.3, () => {
      pose("q16", 2);
      talk(byLang("طيب، {خد|خدي} دي مكانها.", "All right. Take this instead."), byLang("{اضغط|اضغطي} على الهدية {وافتحها|وافتحيها}.", "Press the gift to open it."), 7000);
      G.voice = null;
    });
    later(11.9, () => {
      b.st = "gdrop";
      b.mv = 0;
      b.gone = 0;
      b.al = 1;
      G.show = null;
    });
  }
  function unwrap() {
    const b = BD;
    if (!b || b.st !== "gift") return;
    arm();
    b.st = "gopen";
    if (calm) {
      // standing still he is drawn once: again, when the hat is there to be drawn
      GLR && GLR.hat().then(() => {
        G.hat = 1;
        G.drawn = null;
      });
      cake();
      talk(...NY_HAT[LN()], 6000);
      setTimeout(() => {
        if (BD !== b || dead) return;
        BD = null;
        CK.hidden = true;
        newsNow();
      }, 6200);
      return;
    }
    b.sh = .34;
    b.busy = true;
    clearTimeout(talkT);
    HI.classList.remove("on");
    shower(64);
    b.hat = 0;
    feel("wow", 1.1);
    G.eyesTo = {
      x: DR() * .8,
      y: -.6,
      till: G.clock + .6
    };
    later(.6, () => {
      G.eyesTo = {
        x: 0,
        y: -1,
        till: G.clock + .5
      };
    });
    later(1.75, () => {
      if (b.ny) talk(...NY_HAT[LN()], 5200);else talk(byLang("على مقاسي بالظبط!", "It fits me perfectly!"), byLang("شكراً على الهدية يا {n}.", "Thank you for the gift, {n}."), 4600);
    });
    later(6.4, () => {
      b.gone = 1;
      b.last = 1;
    });
  }
  // one step of the scene, called with every step of his
  function cakeStep(dt) {
    const b = BD,
      k = U();
    b.t += dt;
    G.quiet = 0;
    while (BD === b && b.q.length && b.q[0][0] <= b.t) b.q.shift()[1]();
    if (BD !== b) return;
    if (b.walk) {
      const [x, y, d] = b.walk;
      b.w += dt;
      const u = Math.min(1, b.w / d),
        st = b.w * 11;
      G.x = lerp(x, y, u);
      G.y = -Math.abs(Math.sin(st)) * 5 * k * 1.6;
      G.rot = Math.sin(st) * 3.4;
      if (u === 1) {
        b.walk = null;
        G.y = 0;
      }
    }
    if (b.tip > 0) {
      b.tip -= dt;
      G.rot = DR() * (7 + Math.sin(b.t * 31) * 2.4);
    }
    if (b.hov) {
      const h = b.hov;
      h.t += dt;
      const u = clamp((h.t - .16) / .72, 0, 1);
      G.x = lerp(h.A[0], h.Z[0], u);
      G.y = lerp(h.A[1], h.Z[1], u) + Math.sin(h.t * 9) * 2.5;
      [2, 1, 0].forEach((i, n) => {
        if (u >= n * .5 - .001 && h.t > .16) b.on[i] = 1;
      });
      if (h.t > 1.1) {
        b.hov = null;
        hop(0, 0, {
          arc: 16,
          d: .5,
          then: () => {
            if (BD !== b) return;
            b.st = "lit";
            b.busy = false;
            arm("candle");
            G.vs = -3;
            greet();
            b.idle = b.t + 8.5;
          }
        });
      }
    }
    if (b.st === "drop" || b.st === "gdrop") {
      b.mv = Math.min(1, b.mv + dt / .44);
      if (b.mv === 1) {
        b.sh = .3;
        G.vs = -2.2;
        if (b.st === "drop") {
          b.st = "down";
          later(.35, light);
        } else {
          b.st = "gift";
          b.busy = false;
          arm("gift");
          if (b.ny) {
            const wish = () => {
              if (b.st !== "gift") return;
              greet();
              arm("gift");
            };
            later(.4, wish);
            // whoever has not opened it yet hears it in the other language too
            later(8.4, wish);
          }
          later(b.ny ? 20 : 16, () => unwrap());
        }
      }
    }
    if (b.st === "lit" && b.t > b.idle) {
      b.idle = b.t + rnd(6, 9);
      if (!G.show && !G.hop && !G.voice && !flying && !G.act) pose(Math.random() < .5 ? "q7" : "q8", 1.7);
    }
    if (b.st === "lit" && shut() && G.pt > G.clock - .3 && !HI.classList.contains("on") && near() < 230 && b.t > (b.say || 0)) {
      b.say = b.t + 9;
      greet();
    }
    if (b.flew && !flying) {
      b.flew = 0;
      hooray();
      later(4.4, eat);
    }
    b.lean *= Math.exp(-dt * (b.st === "out" ? 1.5 : 6));
    for (let i = 0; i < 3; i++) b.fl[i] += (b.on[i] - b.fl[i]) * (1 - Math.exp(-dt * (b.on[i] ? 7 : 17)));
    b.sh = Math.max(0, b.sh - dt);
    for (let j = b.sm.length - 1; j >= 0; j--) {
      const s = b.sm[j];
      s.left -= dt;
      if (s.left > 0) {
        s.due += dt * 34;
        while (s.due > 1) {
          s.due--;
          s.p.push({
            l: 0,
            p: b.t * 7 + s.i * 2
          });
        }
      }
      for (let i = s.p.length - 1; i >= 0; i--) if ((s.p[i].l += dt) > 1.5) s.p.splice(i, 1);
      if (s.left < 0 && !s.p.length) b.sm.splice(j, 1);
    }
    for (let i = b.cr.length - 1; i >= 0; i--) {
      const p = b.cr[i];
      p.l += dt;
      p.vy += 720 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += dt * (p.vr || 7);
      if (p.y > 8 && p.vy > 0) {
        p.y = 8;
        p.vy *= -.28;
        p.vx *= .45;
        if (p.vr) p.vr *= .4;
      }
      if (p.l > p.m) b.cr.splice(i, 1);
    }
    if (b.hat !== undefined && !G.hat) {
      b.hat += dt / 1.02;
      if (b.hat >= 1) {
        G.hat = 1;
        G.vs = -5;
        G.shake = .3;
      }
    }
    if (b.gone) {
      b.al -= dt / .6;
      if (b.al <= 0) {
        b.al = 0;
        if (b.last) {
          BD = null;
          CK.hidden = true;
          if (b.ny) setTimeout(newsNow, 1500);
          return;
        }
      }
    }
    cake();
  }
  // a flame that lives: it leans, stretches and flickers. His own red, orange and gold
  function flame(x, y, h, t, lean) {
    const w = h * .34,
      s = ((Math.sin(t * 7.3) + Math.sin(t * 12.7 + 1) * .7 + Math.sin(t * 23.1 + 2) * .35) * .045 + lean) * h,
      up = h * (1 + .08 * Math.sin(t * 10.3) + .06 * Math.sin(t * 17.9 + 1));
    for (const [c, f, g, d] of [["rgba(222,74,10,.92)", 1, 1, 0], ["#ff9418", .82, .86, .015], ["#ffc93f", .6, .68, .03], ["#fff3c4", .34, .42, .06]]) {
      const b = w * f,
        u = up * g,
        z = y - d * h;
      kc.fillStyle = c;
      kc.beginPath();
      kc.moveTo(x, z + b * .22);
      kc.bezierCurveTo(x - b * .9, z + b * .1, x - b * .72 + s * .2 * g, z - u * .42, x + s * g, z - u);
      kc.bezierCurveTo(x + b * .52 + s * .35 * g, z - u * .5, x + b * .95, z + b * .1, x, z + b * .22);
      kc.fill();
    }
  }
  function cake() {
    const b = BD,
      s = B.offsetWidth;
    if (!b || !s || !CK.offsetWidth) return;
    const d = Math.min(devicePixelRatio || 1, 2.5),
      ox = LEFT ? .04 : .95,
      W = Math.round(s * 2.1 * d),
      H = Math.round(s * 1.8 * d);
    if (KC.width !== W || KC.height !== H) {
      KC.width = W;
      KC.height = H;
    }
    kc.setTransform(d, 0, 0, d, s * ox * d, s * .7 * d);
    kc.clearRect(-s, -s, s * 4, s * 3);
    kc.imageSmoothingQuality = "high";
    const k = s / 290,
      dir = DR(),
      X0 = s / 2,
      Y0 = s / 2 + (316 - 181) * k,
      e = b.mv * b.mv * (3 - 2 * b.mv),
      q = b.sh ? Math.sin((1 - b.sh / .34) * Math.PI * 2) * .08 * (b.sh / .3) : 0;
    kc.globalAlpha = clamp(b.al, 0, 1);
    // from his wings down to the floor
    const spot = (hx, hy, m0) => [X0 + dir * lerp(hx, CAKE.off, e) * k, Y0 + lerp(hy, CAKE.floor - 316, e) * k - Math.sin(b.mv * Math.PI) * s * .13, lerp(m0, 1, e)];
    const pic = (n, x, y, m, ax, ay, z, flip) => {
      const im = IM[n];
      if (!im) return;
      kc.save();
      kc.translate(x, y);
      kc.scale((flip ? -1 : 1) * m * (1 + q), m * (1 - q));
      kc.drawImage(im, -ax * z * k, -ay * z * k, im.width * z * k, im.height * z * k);
      kc.restore();
    };
    if (["drop", "down", "lit", "out", "eat"].includes(b.st)) {
      const [x, y, m] = spot(...CAKE.hand, .87);
      pic("c" + (b.st === "eat" ? b.n : 0), x, y, m, 157.5, 315, CAKE.z, dir > 0);
      CAKE.wick.forEach((w, i) => {
        const x1 = x - dir * w[0] * k * m * (1 + q),
          y1 = y - w[1] * k * m * (1 - q);
        if (b.fl[i] > .02 && b.st !== "eat") flame(x1, y1 + 2.5 * k, (i === 1 ? 27 : 24) * k * Math.pow(b.fl[i], .6), calm ? 1.3 + i : b.t + i * 1.7, b.lean * dir * (b.st === "out" ? .9 : 0));
        for (const s of b.sm) if (s.i === i && s.p.length > 2) {
          kc.lineCap = "round";
          for (let j = s.p.length - 1; j > 0; j--) {
            const p = s.p[j],
              r = s.p[j - 1],
              at = o => [x1 + Math.sin(o.p + o.l * 4.2) * (1 + o.l * 7) * k * 1.7 + dir * o.l * 9 * k, y1 - o.l * 74 * k * (1 - .16 * o.l)],
              A = at(p),
              C = at(r);
            kc.strokeStyle = `rgba(112,100,94,${(.42 * Math.min(1, p.l * 7) * Math.pow(1 - p.l / 1.5, 1.4)).toFixed(3)})`;
            kc.lineWidth = (1.5 + p.l * 5) * k;
            kc.beginPath();
            kc.moveTo(...A);
            kc.lineTo(...C);
            kc.stroke();
          }
        }
      });
    }
    if (["gdrop", "gift", "gopen"].includes(b.st)) {
      const [x, y, m] = spot(52, -38, .98),
        z = 118 / 224;
      if (b.st === "gopen") pic("gifto", x + (dir > 0 ? 0 : 0), y, m, 112, 240, z, false);else pic("gift", x, y, m, 112, 258, z, false);
    }
    for (const p of b.cr) {
      kc.save();
      kc.globalAlpha = p.l > p.m - .4 ? Math.max(0, (p.m - p.l) / .4) : 1;
      kc.translate(X0 + p.x * k, Y0 + p.y * k);
      kc.rotate(p.r);
      if (p.im) {
        const im = IM[p.im],
          z = .385 * k;
        kc.drawImage(im, -im.width * z / 2, -im.height * z / 2, im.width * z, im.height * z);
      } else {
        kc.fillStyle = p.c;
        kc.fillRect(-p.z * k, -p.z * k * .8, p.z * 2 * k, p.z * 1.6 * k);
      }
      kc.restore();
    }
    // the hat jumps out of the box, turns once in the air and lands on him
    if (b.hat !== undefined && !G.hat) {
      const u = clamp(b.hat, 0, 1),
        v = u * u * (3 - 2 * u),
        x = lerp(dir * CAKE.off, HAT.x + 7, v),
        y = lerp(-70, HAT.y + BODY.gr1[1] - 316, v) - Math.sin(u * Math.PI) * 92,
        z = HAT.z * lerp(.7, 1, v);
      kc.save();
      kc.globalAlpha = Math.min(1, u * 9);
      kc.translate(X0 + x * k, Y0 + y * k);
      kc.rotate(HAT.r + (1 - v) * dir * -6.28);
      kc.drawImage(IM.hat, -HAT.ox * z * k, -HAT.oy * z * k, IM.hat.width * z * k, IM.hat.height * z * k);
      kc.restore();
    }
    kc.globalAlpha = 1;
  }
  // gold thrown up from beside him; it falls over the page
  async function shower(n = 120) {
    if (flying || calm) return;
    await load();
    const q = B.getBoundingClientRect(),
      k = q.width / 190,
      x = q.left + q.width / 2 + DR() * CAKE.off * q.width / 290,
      y = q.top + q.height * .72,
      P = [],
      side = x > innerWidth / 2 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const far = Math.pow(Math.random(), 1.5),
        big = i % 3;
      P.push({
        k: big ? "gold" + (1 + i % 8) : "coal" + (1 + i % 4),
        gold: big,
        x: x + rnd(-12, 12) * k,
        y,
        vx: side * far * rnd(80, phone() ? 300 : 820) + rnd(-150, 150),
        vy: -rnd(420, phone() ? 1000 : 1080),
        g: 760,
        z: (big ? rnd(.13, .4) : rnd(.06, .13)) * Math.max(.7, k),
        r: rnd(0, 6.3),
        vr: rnd(-4, 4),
        sp: rnd(0, 6.3),
        vs: rnd(4, 11),
        l: -rnd(0, .5),
        m: rnd(1.9, 3.4)
      });
    }
    fall(P);
  }
  // ── the bell ──
  // The bell's own list, each time the page reads it. He tells a notice once a day until it is opened, and only when he
  // stands free: never over his morning card, his cake, or while he is carried.
  let bell = [],
    untold = [];
  const opened = new Set();
  function read(ids) {
    for (const id of ids.split(",")) {
      opened.add(id);
      api.read(id).catch(() => {});
    }
    heard();
  }
  function heard() {
    untold = noticesToKnow(bell.filter(n => !opened.has(n.id)), START.today).filter(n => !n.ids.every(id => seen("bell:" + id)));
  }
  function tell() {
    if (dead || specialRunning || document.hidden || !untold.length || REST || !shut() || acting() || held || flying || MN || BD || G.drop || G.hop || G.act && G.act.till > G.clock || G.offer || G.tease || !NW.hidden || HI.classList.contains("on")) return;
    const l = untold,
      ar = LN() === "ar",
      w = tellNotices(l)[ar ? "ar" : "en"];
    untold = [];
    for (const n of l) for (const id of n.ids) once("bell:" + id);
    // Not answered is not rude here: a notice never makes him sulk.
    G.ignored = 0;
    G.quiet = 0;
    feel("got", 1.4);
    if (!calm) hop(0, 0, {
      arc: 34,
      d: .45
    });
    G.offer = "bell";
    G.offerAr = ar;
    talk(w[0], w[1], 9000);
  }
  const teller = setInterval(tell, 2500);
  // Special edition: the existing bird, poses, renderer and controls are the only UI. All state is local mascot state.
  function keepSpecial() {
    if (specialState) keep({ ...memory(), special: specialState });
  }
  function rememberSpecial(id, unsolicited) {
    if (!specialState) return;
    specialState.recent = [...specialState.recent.filter(k => k !== id), id].slice(-24);
    if (unsolicited) specialState.spoken++;
    keepSpecial();
  }
  function stopSpecial() {
    if (!specialRunning) return;
    specialRunning = false;
    specialDeadline = 0;
    specialGeneration++;
    clearTimeout(specialTimer);
    clearTimeout(talkT);
    G.show = G.act = G.hop = G.walk = G.voice = null;
    G.x = G.y = G.rot = G.hx = G.hy = 0;
    clearSpecialHide();
    HI.classList.remove("on");
    HI.querySelector("b").textContent = "";
    HI.querySelector("span").textContent = "";
    out.querySelector("[data-fino-special-caption]")?.remove();
    if (specialState?.story === "playing") {
      specialState.story = "complete";
      keepSpecial();
    }
  }
  function disableSpecial() {
    stopSpecial();
    out.querySelector("[data-special-mute]")?.remove();
    special = specialState = null;
    delete START.special;
    specialPaused = true;
    clearInterval(specialPoll);
  }
  function specialFree() {
    if (!special || specialState?.muted || specialPaused || dead || REST || document.hidden || !document.hasFocus() || !shut() || specialRunning ||
      specialSensitivePath(location.pathname) || performance.now() - specialLastInput < 5000 ||
      held || flying || MN || BD || G.drop || G.hop || G.offer || acting() || G.act && G.act.till > G.clock || G.tease || !NW.hidden || HI.classList.contains("on")) return false;
    const active = document.activeElement;
    if (active?.matches("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return false;
    return ![...document.querySelectorAll("dialog[open], [role='dialog'], [aria-modal='true'], form[aria-busy='true'], [data-submitting='true']")]
      .some(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  }
  function specialCaption(line) {
    if (!line) return;
    // Plain text only, including on a small screen when the normal assistant is open.
    if (!shut()) {
      out.querySelector("[data-fino-special-caption]")?.remove();
      const note = document.createElement("div");
      note.className = "none said";
      note.dir = "rtl";
      note.dataset.finoSpecialCaption = "";
      note.textContent = you(line);
      out.prepend(note);
    } else talk(line, "", 6000);
  }
  function clearSpecialHide() {
    if (!specialHiding) return;
    specialHiding = false;
    B.style.removeProperty("clip-path");
    put(HI, P0.bubble);
    HI.style.maxWidth = P0.bubble.maxWidth.toFixed(0) + "px";
  }
  function specialHide(motion, done) {
    const width = APP.clientWidth, height = APP.clientHeight;
    const sides = [...document.querySelectorAll("aside, [data-sidebar]")].map(el => el.getBoundingClientRect())
      .filter(r => r.width > 30 && r.width < Math.min(450, width * .65) && r.height > height * .45 && (r.left < 12 || r.right > width - 12));
    const side = sides.find(r => r.left < 12) || sides[0];
    const right = side ? side.right > width - 12 : !LEFT;
    const edge = side ? right ? side.left : side.right : right ? width : 0;
    const center = P0.left + B.offsetWidth / 2;
    const target = edge - center + (right ? 1 : -1) * B.offsetWidth * .22;
    // Mask only the moving bird. The readable caption stays in the available content area above him.
    specialHiding = true;
    const areaLeft = right ? 0 : edge, areaRight = right ? edge : width;
    const x0 = areaLeft - B.offsetLeft, x1 = areaRight - B.offsetLeft;
    const y0 = -B.offsetTop, y1 = height - B.offsetTop;
    B.style.clipPath = `polygon(${x0}px ${y0}px, ${x1}px ${y0}px, ${x1}px ${y1}px, ${x0}px ${y1}px)`;
    const max = Math.min(300, Math.max(80, areaRight - areaLeft - 24));
    put(HI, { left: right ? Math.max(12, areaRight - max - 12) : areaLeft + 12, bottom: P0.bottom + B.offsetHeight + 18 });
    HI.style.maxWidth = `${max}px`;
    const generation = specialGeneration;
    const travel = (destination, next) => {
      const traverse = Math.max(.15, Math.abs(destination - G.x) / 250);
      const dir = destination > G.x ? 1 : -1;
      show(dir > 0 ? "e12~" : "e12", traverse + .1);
      G.walk = { special: true, dir, till: G.clock + traverse, target: destination, then: next };
    };
    travel(target, () => {
      if (!specialRunning || generation !== specialGeneration) return;
      wink();
      reel(motion.frames.map(([pose, seconds]) => [right ? `${pose}~` : pose, seconds]), () => {
        if (!specialRunning || generation !== specialGeneration) return;
        hop(G.x, 0, { arc: 26, d: .35, then: () => travel(0, () => { clearSpecialHide(); done(); }) });
      });
    });
  }
  function startSpecialScene(scene, unsolicited = false) {
    if (!special || specialState?.muted || specialPaused || REST || dead || specialSensitivePath(location.pathname)) return;
    if (unsolicited && specialState.spoken >= SPECIAL_TIMING.maxDialogue) return;
    stopSpecial();
    specialRunning = true;
    specialDeadline = performance.now() + 25000;
    const generation = ++specialGeneration;
    rememberSpecial(scene.id, unsolicited);
    if (scene.line) specialCaption(scene.line);
    const motion = SPECIAL_MOTIONS[scene.animation];
    const finish = () => {
      if (!specialRunning || generation !== specialGeneration) return;
      if (scene.after) {
        specialCaption(scene.after);
        specialTimer = setTimeout(() => {
          if (generation !== specialGeneration) return;
          const opening = specialState?.story === "playing";
          stopSpecial();
          if (opening && specialFree()) welcomeSpecial();
        }, 4200);
      } else specialTimer = setTimeout(() => generation === specialGeneration && stopSpecial(), scene.line ? 2600 : 100);
    };
    if (!motion || calm || !GLR) {
      specialTimer = setTimeout(finish, scene.line ? 2800 : 100);
      return;
    }
    G.rest = 12;
    if (motion.feel) feel(motion.feel, 2.1);
    if (motion.hide && shut()) { specialHide(motion, finish); return; }
    if (motion.hop && shut()) hop(0, 0, { arc: motion.hop, d: .65 });
    if (motion.sparks && shut()) feathers(4, 0);
    if (motion.frames?.length) reel(motion.frames.map(([pose, seconds]) => [pose, seconds]), finish);
    else specialTimer = setTimeout(finish, 1900);
  }
  function specialTap() {
    if (!specialState || !special || specialState.muted) return;
    const pool = specialTaps++ % 2 ? special.secondClick : special.firstClick;
    const scene = specialPick(pool, specialState.recent);
    if (scene) startSpecialScene(scene);
  }
  function welcomeSpecial() {
    if (!specialState || !special || specialState.muted) return;
    specialState.story = "complete";
    keepSpecial();
    const scene = specialPick(special.reunion, specialState.recent);
    if (scene) startSpecialScene(scene);
  }
  function specialStep() {
    if (specialRunning && performance.now() >= specialDeadline) stopSpecial();
    if (!specialFree()) { if (specialRunning && (document.hidden || !document.hasFocus() || specialSensitivePath(location.pathname))) stopSpecial(); return; }
    const today = specialDate.format(new Date());
    if (specialState.day !== today) { specialState = specialMemory(specialState, today); keepSpecial(); }
    if (specialState.story === "new" && specialState.spoken < SPECIAL_TIMING.maxDialogue) {
      specialState.story = "playing";
      const scene = specialPick(special.opening, specialState.recent);
      if (scene) startSpecialScene(scene, true);
      return;
    }
    const due = specialDue(true);
    if (due === "dialogue") {
      const scene = specialDialogue(special, specialState, new Date().getHours());
      if (scene) startSpecialScene(scene, true);
    } else if (due && !calm) {
      const pool = due === "gesture" ? SPECIAL_GESTURES : SPECIAL_ACTIONS;
      const scene = specialPick(pool.map(animation => ({ id: `silent:${animation}`, animation, line: "" })), specialState.recent);
      if (scene) startSpecialScene(scene);
    }
  }
  const specialPoll = special ? setInterval(specialStep, 1000) : undefined;
  if (special) {
    on(inp, "keydown", e => {
      if (e.key !== "Enter" || !special || specialState?.muted || specialPaused || specialSensitivePath(location.pathname) || !friendlyFino(inp.value)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      inp.value = "";
      home();
      fit();
      welcomeSpecial();
    }, { capture: true });
    on(window, "blur", stopSpecial);
    on(document, "visibilitychange", () => { if (document.hidden) stopSpecial(); });
    on(document, "focusin", e => { if (e.target !== HOST) { specialLastInput = performance.now(); stopSpecial(); } });
    on(window, "keydown", () => { specialLastInput = performance.now(); if (shut()) stopSpecial(); }, { capture: true });
    on(window, "pointerdown", e => {
      if (!e.composedPath().includes(HOST)) { specialLastInput = performance.now(); stopSpecial(); }
    }, { capture: true, passive: true });
    on(window, "resize", stopSpecial);
    on(document, "submit", () => { specialLastInput = performance.now(); stopSpecial(); }, { capture: true });
  }
  // ── he comes in ──
  APP.classList.toggle("rest", REST);
  place();
  home();
  if (REST) GLR && GLR.need(["sl1", "sl2", "sl3", "sl4"]);else if (START.birthday && once("birthday")) {
    api.seen("birthday").catch(() => {});
    dayOn(true, true);
  } else if (START.newYear && once("newYear")) {
    api.seen("newYear").catch(() => {});
    yearOn();
  } else if (START.news.show && once("news")) {
    api.seen("news").catch(() => {});
    morn(true);
  }
  // the first time that day he looks round the edge of the screen, jumps to his place and greets. After that he is simply there
  else if (!calm && once("hello") && GLR) GLR.ready.then(() => {
    if (dead) return;
    const L = LIM(),
      m = LEFT;
    G.x = m ? -(B.offsetLeft + B.offsetWidth / 2) : L.r;
    G.away = -3;
    show(m ? "peek" : "peek~", 1.7);
    setTimeout(() => {
      if (shut() && !G.tease && !dead) hop(0, 0, {
        arc: 54,
        d: .62,
        then: () => {
          if (!shut()) return;
          hello(true);
          feel("grin", .01);
          setTimeout(() => {
            if (!G.tease && !G.offer) hello(false);
          }, 4200);
        }
      });
    }, 1700);
  });
  // the drawings he uses most, then, when nothing else is going on, the rest: only into the browser's own store, and never on a slow or counted line
  const net = navigator.connection,
    later1 = globalThis.requestIdleCallback ? f => requestIdleCallback(f, {
      timeout: 4000
    }) : f => setTimeout(f, 300);
  if (GLR && !calm) GLR.ready.then(() => later1(() => {
    if (dead) return;
    GLR.need("b1 b2 b3 sm1 sm2 el er eu ed l r u d tk1 tk2 tk3 tk5 tk6 tk7 tk8 ts1 ts2 ts3 ts4 wl1 wl2 wl3 wl4 wr1 wr2 wr3 wr4".split(" "));
    GLR.needBody(["gr2", "gr3", "gr4", "j1", "j2", "j3", "j4", "rp"]);
  }));
  HOST.style.visibility = "visible";
  return {
    destroy() {
      dead = true;
      disableSpecial();
      HOST.removeAttribute("data-open");
      clearInterval(teller);
      leave.abort();
    },
    // the bell's list, as the page read it
    notices(list) {
      bell = list;
      heard();
    },
    // a page's own bar at the foot of the screen came or went: he stands on top of it
    ground(high) {
      if (held || G.drop || flying || high === screenNow().foot) return;
      const from = P0.bottom + screenNow().foot;
      HOST.style.setProperty("--foot", high + "px");
      place();
      const by = P0.bottom + high - from;
      if (calm || REST || !shut() || acting()) return;
      G.y = by;
      hop(0, 0, {
        arc: 24,
        d: .4
      });
    },
    open: () => open(true),
    pauseSpecial() { specialPaused = true; stopSpecial(); },
    resumeSpecial() { if (special) specialPaused = false; },
    disableSpecial
  };
}
