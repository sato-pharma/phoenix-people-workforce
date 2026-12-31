import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { POST as receiveWebhook } from "../app/api/webhooks/whatsapp/route.ts";
import { enforceRecruitmentCvEmailBlock } from "../src/lib/notifications/recruitment-cv-channel-guard.ts";
import { noticeHiddenFromSeat } from "../src/lib/notifications/seat-notice-filter.ts";
import { asksOnlyIfAvailable, isBuyerMessage } from "../src/lib/recruitment/inbound/whatsapp-buyer.ts";
import { alertIfBuyerWrote, buyerWordsAroundPhoto } from "../src/lib/recruitment/inbound/whatsapp-buyer-alert.ts";
import { handleUnreadableWhatsAppCv } from "../src/lib/recruitment/inbound/whatsapp-unreadable-cv.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// Every sentence, name and number here is made up, in the shape the real chats had on 23 Dec 2026.

const BUYERS = [
  "السلام عليكم، المنتج بيتباع فين في اسكندرية؟",
  "عايزة أشتري المنتج لو سمحت",
  "طلبت أوردر من الموقع ووصل ناقص علبة",
  "لو سمحت عايز الغي الطلب",
  "المنتج اتأخر عليا بقاله أسبوع",
  "العلبة بكام؟",
  "محتاجه ٣ علب",
  "بيخسس قد ايه ويتاخد امتى",
  "ايه طريقة الاستخدام؟",
  "هل ساتوسليم مناسب لمرضى السكر؟",
  "وأبحث عن منتج دوائي للأعصاب",
  "ممكن اتواصل مع حد من المبيعات يشرح المنتجات",
  "حابب أكون وكيل لمنتجاتكم في بلدي",
  "Hello, where can I buy it?",
  "I want to cancel my order please",
];

/** What applicants and suppliers write. One of these read as a buyer teaches the reader to ignore the alert. */
const NOT_BUYERS = [
  "السلام عليكم، هل الوظيفة متاحة؟",
  "هل متاح",
  "تم ارسال الطلب، هل الطلب وصل؟",
  "انا طالب في كلية صيدلة",
  "خبرة ٣ سنين مبيعات في شركة ادوية",
  "عندي خبرة في بيع المنتج للصيدليات وسعر المنتج",
  "احنا شركة طباعة بنعمل العلب والكراتين",
  "We print packaging and boxes, want to buy it?",
  "عايز اقدم على شغل مندوب",
  "I sent my CV yesterday, any update?",
  "شكرا",
  "",
  null,
];

export function runWhatsAppBuyerWordsTests(): void {
  for (const text of BUYERS) assert.equal(isBuyerMessage(text), true, `a buyer: ${text}`);
  for (const text of NOT_BUYERS) assert.equal(isBuyerMessage(text), false, `not a buyer: ${text}`);

  for (const text of ["هل متاح", "السلام عليكم هل هو متوفر؟", "is it available?", "Available now"]) {
    assert.equal(asksOnlyIfAvailable(text), true, text);
  }
  for (const text of ["هل الوظيفة متاحة", "متاح للعمل فورا", "I am available for an interview", ""]) {
    assert.equal(asksOnlyIfAvailable(text), false, `an applicant, not a question about a photo: ${text}`);
  }

  assert.equal(buyerWordsAroundPhoto("بكام؟", ["هل متاح"]), "بكام؟", "the photo's own words come first");
  assert.equal(buyerWordsAroundPhoto(null, ["صباح الخير", "هل متاح"]), "هل متاح");
  assert.equal(buyerWordsAroundPhoto(null, ["صباح الخير", "دي شهادتي"]), null, "a photographed certificate is nobody's order");
}

const APP_SECRET = "stand-in-app-secret";
const HR_LINE = "700000000000001";
const RECRUITMENT_LINE = "700000000000002";
const FORWARDER = "201000000099";
const ENV = {
  RECRUITMENT_WHATSAPP_IMPORT_SENDERS: FORWARDER,
  WHATSAPP_ACCESS_TOKEN: "stand-in-token",
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_INBOX_HANDSET_PHONE_NUMBER_ID: HR_LINE,
  WHATSAPP_INBOX_RECRUITMENT_PHONE_NUMBER_ID: RECRUITMENT_LINE,
};

const world = (over: Partial<StandIn> = {}): StandIn => ({
  outbound: (seen) => (seen.target === "graph.facebook.com" ? { body: { messages: [{ id: "wamid.sent" }] }, status: 200 } : null),
  ...over,
  tables: {
    app_auth_users: [
      { auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" },
      { auth_email: "ta@example.com", hr_id: "TA-1", is_active: true, role: "HR Resourcing" },
      { auth_email: "hr@example.com", hr_id: "HR-1", is_active: true, role: "HR Operations" },
    ],
    ats_cv_intake_events: [],
    notification_deliveries: [],
    notification_events: [],
    whatsapp_inbox_messages: [],
    ...over.tables,
  },
});

let sent = 0;
const nextId = () => `wamid.${(sent += 1)}`;

/** One typed message from Meta, signed, through the webhook itself. */
async function write(text: string, from: Row = { from: "201000000001" }, line = HR_LINE): Promise<void> {
  const phone = typeof from.from === "string" ? from.from : undefined;
  const contact = phone ? { profile: { name: "Test Buyer" }, wa_id: phone } : { profile: { name: "Test Buyer", username: "test.buyer" }, user_id: from.from_user_id };
  const message = { ...from, id: nextId(), text: { body: text }, timestamp: String(Math.floor(Date.now() / 1000)), type: "text" };
  const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [contact], messages: [message], metadata: { phone_number_id: line } } }] }] });
  const signature = `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}`;
  const response = await receiveWebhook(
    new Request("http://localhost/api/webhooks/whatsapp", { body, headers: { "x-hub-signature-256": signature }, method: "POST" }),
  );
  assert.equal(response.status, 200);
}

const photo = (over: Partial<Parameters<typeof handleUnreadableWhatsAppCv>[0]> = {}) =>
  handleUnreadableWhatsAppCv({
    caption: null,
    cause: "not_recognised",
    contactName: "Test Buyer",
    deliveredToPhoneNumberId: HR_LINE,
    filename: null,
    historical: false,
    importSenders: [FORWARDER],
    userId: null,
    username: null,
    waId: "201000000001",
    wamid: nextId(),
    ...over,
  });

const notices = (standIn: StandIn) => standIn.tables.notification_events!.map((row) => row.event_type);
const repliesToSender = (seen: Seen[]) => seen.filter((entry) => entry.target === "graph.facebook.com" && entry.method === "POST").length;
const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(standIn, body, { env: ENV });

export async function runWhatsAppBuyerAlertTests(): Promise<void> {
  // A customer writes three times in one day. The Super Admin alone is told, once, and never by email.
  const customer = world();
  await run(customer, async (seen) => {
    await write("السلام عليكم، المنتج بيتباع فين في اسكندرية؟");
    assert.deepEqual(notices(customer), ["recruitment_whatsapp_buyer"], "one notice, and not the applicant's one beside it");
    assert.equal(repliesToSender(seen), 1, "what the sender is told is unchanged");
    const [told] = customer.tables.notification_events!;
    assert.equal(told!.employee_hr_id, "B-10");
    const alert = JSON.stringify(told!.metadata);
    for (const part of [/Test Buyer/, /\+201000000001/, /HR handset/, /بيتباع فين/, /whatsapp-inbox/]) assert.match(alert, part);
    await write("عايزة أشتري المنتج لو سمحت");
    await write("العلبة بكام؟");
    assert.ok(!seen.some((entry) => entry.table === "notification_outbox"), "never an email");
  });
  assert.equal(notices(customer).length, 1, "three messages from one customer are one alert");
  const channels = customer.tables.notification_deliveries!.map((row) => String(row.channel)).sort();
  assert.equal(new Set(channels).size, channels.length, `each channel once: ${channels.join()}`);
  assert.ok(channels.includes("in_app") && channels.includes("telegram") && !channels.includes("email"), channels.join());

  // Two customers are two alerts, and a WhatsApp username that shares no number is one of them.
  const two = world();
  await run(two, async () => {
    await write("العلبة بكام؟", { from: "201000000001" }, RECRUITMENT_LINE);
    await write("العلبة بكام؟", { from_user_id: "EG.900000000001" });
  });
  assert.deepEqual(notices(two), ["recruitment_whatsapp_buyer", "recruitment_whatsapp_buyer"]);
  assert.match(JSON.stringify(two.tables.notification_events![1]!.metadata), /@test\.buyer/);

  // An applicant is an applicant: their own notice, as before.
  const applicant = world();
  await run(applicant, () => write("السلام عليكم، هل الوظيفة متاحة؟"));
  assert.deepEqual(notices(applicant), ["recruitment_whatsapp_text_only"]);

  // A forwarding handset and an old chat replayed are nobody waiting.
  const quiet = world();
  await run(quiet, async () => {
    await write("العلبة بكام؟", { from: FORWARDER });
    const old = { contactName: null, deliveredToPhoneNumberId: HR_LINE, from: "201000000001", historical: true, userId: null, username: null, wamid: nextId() };
    assert.equal(await alertIfBuyerWrote({ importSenders: [], sender: old, text: "العلبة بكام؟" }), false);
  });
  assert.deepEqual(notices(quiet), []);

  // Nobody could be told about the customer: the ordinary notice is not held back.
  const failing = world({ failReads: { ats_cv_intake_events: { body: { code: "57014", message: "statement timeout" }, status: 500 } } });
  await run(failing, async () => {
    const sender = { contactName: null, deliveredToPhoneNumberId: HR_LINE, from: "201000000001", historical: false, userId: null, username: null, wamid: nextId() };
    assert.equal(await alertIfBuyerWrote({ importSenders: [], sender, text: "هل متاح" }), false, "a failed read is not an alert, and never throws");
  });

  // "Is it available?" and the photo of the thing, whichever comes first.
  const typed = (minutesAgo: number): Row => ({
    body: "هل متاح",
    contact_wa_id: "201000000001",
    direction: "inbound",
    message_type: "text",
    sent_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  });
  const wordsFirst = world({ tables: { whatsapp_inbox_messages: [typed(1)] } });
  await run(wordsFirst, async (seen) => {
    await photo();
    assert.equal(repliesToSender(seen), 1, "they are still asked for a file, as before");
  });
  assert.deepEqual(notices(wordsFirst), ["recruitment_whatsapp_buyer"], "not the unreadable CV notice beside it");
  assert.match(JSON.stringify(wordsFirst.tables.notification_events![0]!.metadata), /sent a photo and wrote/);

  const readPhoto = { channel: "whatsapp", created_at: new Date().toISOString(), id: "event-1", outcome: "ignored_unsupported_attachment", sender_identifier: "+201000000001" };
  const photoFirst = world({ tables: { ats_cv_intake_events: [readPhoto] } });
  await run(photoFirst, () => write("هل متاح"));
  assert.deepEqual(notices(photoFirst), ["recruitment_whatsapp_buyer"]);

  // The same words with no photo, or an hour before one, are an applicant's.
  const noPhoto = world();
  await run(noPhoto, () => write("هل متاح"));
  assert.deepEqual(notices(noPhoto), ["recruitment_whatsapp_text_only"]);
  const longAgo = world({ tables: { whatsapp_inbox_messages: [typed(60)] } });
  await run(longAgo, async () => void (await photo()));
  assert.deepEqual(notices(longAgo), ["recruitment_whatsapp_unreadable_cv"]);

  // The words can be on the photo itself.
  const captioned = world();
  await run(captioned, async () => void (await photo({ caption: "بكام ده؟" })));
  assert.deepEqual(notices(captioned), ["recruitment_whatsapp_buyer"]);

  assert.deepEqual(
    enforceRecruitmentCvEmailBlock(["email", "in_app", "telegram", "push"], "recruitment", "recruitment_whatsapp_buyer"),
    ["in_app", "telegram", "push"],
    "no setting can turn an email on",
  );
  assert.equal(noticeHiddenFromSeat("HR Resourcing", "recruitment_whatsapp_buyer"), true, "Talent Acquisition is not shown it");
}
