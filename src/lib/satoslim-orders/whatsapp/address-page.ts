// The Satoslim address page (owner, 1 Jan 2027: "Same questions on our own page, opened by a button in the chat"). One
// complete HTML document from one pure function: no script, two letters' files and two drawings, so it opens on any phone
// and works where scripts do not. Served by app/api/public/satoslim-address/[token]/route.ts.
//
// 🔴 IT SHOWS NOTHING ABOUT THE BUYER OR THE ORDER: no name, number, product or old address. What was typed comes back only
// to whoever just typed it, when an answer is missing or could not be saved, and always through `esc`.
//
// The look is the approved Satoslim identity (skill `satoslim-identity`), the same as the buyer's order page: lime, dark
// green and cream, Baloo Bhaijaan 2 and Cairo, and orange for the one line only. It speaks to "you" in the plural, so to a
// woman and to a man alike. Not a word about the product beyond the fixed line and the licence.

import { missingAddressFields, SATOSLIM_ADDRESS_LIMITS, SATOSLIM_FORM_GOVERNORATES, type SatoslimAddressField, type SatoslimAddressFields } from "./address-form-answer";
import { SATOSLIM_TEAM_PHONE, SATOSLIM_TEAM_WA_ID } from "./rules";

export type SatoslimAddressPageView =
  /** The four questions. `typed` = what was just sent; `unsaved` = it was complete, and the server could not keep it. */
  | { view: "form"; typed?: SatoslimAddressFields; unsaved?: boolean }
  /** `chat` = the bot's own number, for the way back. */
  | { view: "done"; chat: string }
  /** Used, older than a day, switched off, or no such page: one answer for all, so nothing can be learned from it. */
  | { view: "closed" }
  /** Phoenix could not look, or too many tries. */
  | { view: "later" };

const HEAD: Record<SatoslimAddressPageView["view"], { title: string; line: string }> = {
  closed: { line: "اللينك بيفتح يوم واحد بس. لو العنوان لسه محتاج تعديل، كلّموا فريق ساتوسليم.", title: "اللينك ده اتقفل" },
  done: { line: "شكراً ليكم. العنوان بقى عند فريق ساتوسليم.", title: "وصلنا العنوان الجديد" },
  form: { line: "اكتبوا العنوان اللي يوصل عليه الطلب.", title: "عنوان التوصيل" },
  later: { line: "الصفحة ما فتحتش. استنوا دقيقة وافتحوها تاني.", title: "ثواني ونكمّل" },
};

const FIXED_LINE = "مكمل غذائي يدعم التحكم في الوزن، كجزء من نظام غذائي متوازن ونمط حياة صحي.";
const LICENCE_LINE = "هيئة سلامة الغذاء المصرية، رقم 2025/12088";

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

const CSS = `
@font-face{font-family:"Cairo";font-weight:400 700;font-display:swap;src:url("/fonts/cairo-arabic.woff2") format("woff2");unicode-range:U+0600-06FF,U+200C-200E}
@font-face{font-family:"Cairo";font-weight:400 700;font-display:swap;src:url("/fonts/cairo-latin.woff2") format("woff2");unicode-range:U+0020-007E}
@font-face{font-family:"Baloo Bhaijaan 2";font-weight:400 800;font-display:swap;src:url("/fonts/baloo-bhaijaan-2-arabic.woff2") format("woff2");unicode-range:U+0600-06FF,U+200C-200E}
:root{--lime:#a6c24c;--forest:#1b4d0a;--cream:#fbf8ea;--ink:#17300d;--soft:#4c5e3f;--edge:#8f9670;--paper:#fffef8;--bad:#8c2a1c;--head:"Baloo Bhaijaan 2","Cairo","Segoe UI",sans-serif;color-scheme:light}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:var(--cream);color:var(--ink);font:400 17px/1.7 "Cairo","Segoe UI",Tahoma,sans-serif}
p,h1{margin:0}
.in{width:100%;max-width:560px;margin:0 auto;padding-inline:20px}
header{background:var(--lime);color:var(--forest);padding-block:18px 24px}
header img{display:block;width:118px;height:auto;margin-inline-start:-4px}
h1{font:800 2.25rem/1.2 var(--head);margin-top:16px;text-wrap:balance}
header p{font-size:1.1rem;font-weight:600;margin-top:6px;text-wrap:pretty}
main{flex:1;padding-block:26px 40px}
.f{margin-bottom:22px}
label{display:block;font-weight:700;font-size:1.1rem;color:var(--forest)}
label small{font-weight:400;font-size:.92rem;color:var(--soft)}
.hint{color:var(--soft);font-size:.95rem;line-height:1.5}
input,select,textarea{display:block;width:100%;min-height:54px;margin-top:7px;padding:10px 14px;border:1.5px solid var(--edge);border-radius:3px;background:var(--paper);color:var(--ink);font:inherit;-webkit-appearance:none;appearance:none}
textarea{min-height:92px;resize:none;line-height:1.6}
select{padding-inline-end:44px;background:var(--paper) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 9' fill='none' stroke='%231b4d0a' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M1.5 1.5 7 7l5.5-5.5'/%3E%3C/svg%3E") no-repeat left 16px center/14px}
.wrong input,.wrong select,.wrong textarea{border-color:var(--bad);border-width:2px}
.say{color:var(--bad);font-weight:700;font-size:1rem;margin-top:6px}
.note{border:2px solid var(--bad);border-radius:3px;color:var(--bad);font-weight:700;padding:10px 14px;margin-bottom:22px}
.go{display:flex;width:100%;min-height:56px;align-items:center;justify-content:center;padding:8px 18px;border:0;border-radius:3px;background:var(--forest);color:var(--cream);font:700 1.18rem/1.4 "Cairo","Segoe UI",sans-serif;text-align:center;text-decoration:none;cursor:pointer}
.go:hover{background:#14390a}
.why{margin-top:12px;color:var(--soft);font-size:.95rem;text-align:center}
.line{display:block;width:100%;height:auto;margin:6px 0 26px}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--forest);outline-offset:2px}
footer{background:var(--forest);color:var(--cream);padding-block:20px 26px;font-size:.92rem;line-height:1.65}
footer p+p{margin-top:6px}
footer a{color:var(--cream);font-weight:700;display:inline-block;padding:8px 2px}
footer :focus-visible{outline-color:var(--lime)}
`;

type Question = { name: SatoslimAddressField; label: string; hint?: string; optional?: boolean; missing?: string; control: (attributes: string, value: string) => string };

const QUESTIONS: readonly Question[] = [
  {
    control: (attributes, value) =>
      `<select ${attributes} autocomplete="address-level1"><option value="">اختاروا المحافظة</option>${SATOSLIM_FORM_GOVERNORATES.map((option) => `<option value="${option.id}"${option.id === value ? " selected" : ""}>${esc(option.title)}</option>`).join("")}</select>`,
    label: "المحافظة",
    missing: "اختاروا المحافظة.",
    name: "governorate",
  },
  {
    control: (attributes, value) => `<input ${attributes} type="text" autocomplete="address-level2" enterkeyhint="next" maxlength="${SATOSLIM_ADDRESS_LIMITS.area}" value="${esc(value)}">`,
    label: "المنطقة أو المدينة",
    missing: "اكتبوا المنطقة أو المدينة.",
    name: "area",
  },
  {
    control: (attributes, value) => `<textarea ${attributes} autocomplete="street-address" rows="2" maxlength="${SATOSLIM_ADDRESS_LIMITS.street}">${esc(value)}</textarea>`,
    hint: "رقم العمارة واسم الشارع، والدور والشقة لو فيه",
    label: "الشارع والعمارة",
    missing: "اكتبوا الشارع والعمارة.",
    name: "street",
  },
  {
    control: (attributes, value) => `<input ${attributes} type="text" autocomplete="off" enterkeyhint="done" maxlength="${SATOSLIM_ADDRESS_LIMITS.landmark}" value="${esc(value)}">`,
    hint: "مكان معروف قريب من العنوان",
    label: "علامة مميزة",
    name: "landmark",
    optional: true,
  },
];

function question(item: Question, value: string, wrong: boolean, first: boolean): string {
  const said = [item.hint ? `${item.name}-hint` : null, wrong ? `${item.name}-say` : null].filter(Boolean).join(" ");
  const attributes = [`id="${item.name}"`, `name="${item.name}"`, item.optional ? "" : "required", said ? `aria-describedby="${said}"` : "", wrong ? 'aria-invalid="true"' : "", first ? "autofocus" : ""].filter(Boolean).join(" ");
  return `<div class="f${wrong ? " wrong" : ""}"><label for="${item.name}">${item.label}${item.optional ? " <small>(اختياري)</small>" : ""}</label>${item.hint ? `<p class="hint" id="${item.name}-hint">${item.hint}</p>` : ""}${item.control(attributes, value)}${wrong ? `<p class="say" id="${item.name}-say">${item.missing}</p>` : ""}</div>`;
}

function formBody(typed: SatoslimAddressFields | undefined, unsaved: boolean): string {
  const missing = typed ? missingAddressFields(typed) : [];
  const fields = QUESTIONS.map((item) => question(item, typed?.[item.name] ?? "", missing.includes(item.name), missing[0] === item.name)).join("");
  const note = unsaved ? `<p class="note" role="alert">العنوان ما اتحفظش. استنوا دقيقة ودوسوا على إرسال العنوان تاني.</p>` : "";
  return `${note}<form method="post">${fields}<button class="go" type="submit">إرسال العنوان</button><p class="why">العنوان ده لتوصيل الطلب بس.</p></form>`;
}

function teamButton(): string {
  return `<a class="go" href="https://wa.me/${SATOSLIM_TEAM_WA_ID}?text=${encodeURIComponent("لو سمحتم، فيه تعديل في عنوان التوصيل.")}">كلّموا الفريق على واتساب</a>`;
}

function body(view: SatoslimAddressPageView): string {
  if (view.view === "form") return formBody(view.typed, view.unsaved === true);
  // The identity's one line: tangled where it starts, straight at its end.
  if (view.view === "done") return `<img class="line" src="/brand/satoslim/line.svg" alt="" width="1920" height="900"><a class="go" href="https://wa.me/${view.chat}">ارجعوا للمحادثة على واتساب</a>`;
  if (view.view === "later") return `<a class="go" href="">افتحوها تاني</a>`;
  return teamButton();
}

export function satoslimAddressPage(view: SatoslimAddressPageView): string {
  const missing = view.view === "form" && view.typed ? missingAddressFields(view.typed).length > 0 : false;
  const head = missing ? { ...HEAD.form, line: "فاضل حاجة بسيطة في العنوان." } : HEAD[view.view];
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'"><meta name="robots" content="noindex,nofollow"><meta name="format-detection" content="telephone=no"><meta name="theme-color" content="#a6c24c"><title>${head.title} | ساتوسليم</title><style>${CSS}</style></head>
<body><header><div class="in"><img src="/brand/satoslim/name-forest.svg" alt="ساتوسليم" width="118" height="44"><h1>${head.title}</h1><p>${head.line}</p></div></header><main class="in">${body(view)}</main><footer><div class="in"><p>سؤال تاني؟ فريق ساتوسليم: <a href="tel:+${SATOSLIM_TEAM_WA_ID}" dir="ltr">${SATOSLIM_TEAM_PHONE}</a></p><p>${FIXED_LINE}</p><p>${LICENCE_LINE}</p></div></footer></body></html>
`;
}
