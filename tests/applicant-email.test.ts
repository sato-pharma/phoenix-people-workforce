import assert from "node:assert/strict";

import { GET as applyFormGet, POST as applyFormPost } from "../app/api/public/apply/route.ts";
import { applicantEmailProblem, forgetMailDomainsForTests } from "../src/lib/recruitment/applicant-email.ts";
import { drainInboundIntake } from "../src/lib/recruitment/inbound/intake-worker.ts";
import { askForWorkingEmail } from "../src/lib/recruitment/inbound/whatsapp-email-check.ts";
import { emailAnswerIn } from "../src/lib/recruitment/inbound/whatsapp-email-check-words.ts";
import { RATE_LIMIT_ALLOWS, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";
import { CANDIDATE_ID, LINE, SESSIONS, WA_ID, deliver, run, scene, sentToApplicant } from "./support/whatsapp-screening-form-scene.ts";

// Telling an applicant their email address cannot receive mail (owner, 24 Dec 2026, "Build item 117").
//
// The careers form's route, the WhatsApp webhook and the CV worker are DRIVEN; the lookup answers what Cloudflare
// really said about each domain that day. Nothing leaves the machine.

const LOOKUP = "cloudflare-dns.com";
const CHECKS = "ats_whatsapp_email_checks";

/** The real answers of 24 Dec 2026: mail records, "takes none", "no such domain", "could not say". */
const DOMAINS: Record<string, { status: number; mx?: string[]; a?: string[] }> = {
  "example.com": { mx: ["0 ."], status: 0 },
  "gmail.co": { mx: ["0 ."], status: 0 },
  "gmail.comnationality": { status: 3 },
  "gmail.com": { mx: ["10 alt1.gmail-smtp-in.l.google.com."], status: 0 },
  "gu.edu.eg": { mx: ["0 gu-edu-eg.mail.protection.outlook.com."], status: 0 },
  "hotmail.co": { status: 0 },
  "hotmail.con": { status: 3 },
  "hotmail.es": { mx: ["10 eur.olc.protection.outlook.com."], status: 0 },
  "own-address.example": { a: ["192.0.2.7"], status: 0 },
  "servers-down.example": { status: 2 },
  "yahoo.com.br": { mx: ["10 mx-apac.mail.gm0.yahoodns.net."], status: 0 },
  "yahoo.co": { mx: ["0 ."], status: 0 },
  "yahoo.om": { status: 3 },
  "yahoo.parked.net": { mx: ["10 mail.parking-company.example."], status: 0 },
};

function lookupAnswer(seen: Seen) {
  if (seen.target !== LOOKUP) return null;
  const asked = seen.params ?? new URLSearchParams();
  const known = DOMAINS[asked.get("name") ?? ""];
  if (!known) return null;
  const type = asked.get("type");
  const records = type === "MX" ? (known.mx ?? []) : type === "A" ? (known.a ?? []) : [];
  return { body: { Answer: records.map((data) => ({ data, type: type === "MX" ? 15 : 1 })), Status: known.status }, status: 200 };
}
const lookups = (seen: Seen[]) => seen.filter((entry) => entry.target === LOOKUP);

async function testWhichAddressesWork() {
  forgetMailDomainsForTests();
  await withPostgrestStandIn(
    { outbound: lookupAnswer, tables: {} },
    async (seen) => {
      const works = async (email: string) => (await applicantEmailProblem(email)) === null;
      for (const email of ["sara@gmail.com", "sara@gu.edu.eg", "sara@hotmail.es", "sara@yahoo.com.br", "sara@own-address.example", "", null as unknown as string]) {
        assert.ok(await works(email), `🔴 ${String(email)} is a real address, and refusing it loses an applicant`);
      }
      for (const email of ["sara@servers-down.example", "sara@nobody-answered.example"]) assert.ok(await works(email), `🔴 ${email}: any doubt passes`);

      const likely = async (email: string) => (await applicantEmailProblem(email))?.likely;
      assert.equal(await likely("sara@gamil.com"), "sara@gmail.com", "🔴 gamil.com takes mail, and it is a stranger's");
      assert.equal(await likely("Sara@Yahoo.om"), "sara@yahoo.com");
      assert.equal(await likely("sara@gmail.co"), "sara@gmail.com");
      assert.equal(await likely("sara@yahoo.co"), "sara@yahoo.com");
      assert.equal(await likely("sara@hotmail.con"), "sara@hotmail.com");
      assert.equal(await likely("sara@hotmail.co"), "sara@hotmail.com", "a domain with no mail and no address of its own");
      assert.equal(await likely("sara@yahoo.parked.net"), "sara@yahoo.com", "a provider's name on somebody else's servers");
      assert.equal(await likely("sara@example.com"), null, "no guess is offered where there is none");
      assert.equal(await likely("sara.gmail.com"), null);
      assert.equal(await likely("sara@gmail.comnationality"), null, "a word of the CV stuck to the end");

      const names = lookups(seen).map((entry) => entry.params?.get("name") ?? "");
      assert.ok(names.length > 0 && names.every((name) => !name.includes("@") && !/sara/i.test(name)), "🔴 only the part after the @ ever leaves Phoenix");
      const before = lookups(seen).length;
      await applicantEmailProblem("omar@gu.edu.eg");
      assert.equal(lookups(seen).length, before, "a domain is looked up once, not for every applicant");
    },
    { resets: [forgetMailDomainsForTests] },
  );
}

async function testTheCareersForm() {
  const standIn: StandIn = {
    // Filing starts with this row. It stops there, so the stand-in's CV is never opened.
    failWrites: { ats_cv_intake_events: { body: { code: "57014", message: "stopped here by the test" }, status: 500 } },
    outbound: (seen) =>
      seen.target === "www.google.com" ? { body: { score: 0.9, success: true }, status: 200 } : lookupAnswer(seen),
    rpc: { ...RATE_LIMIT_ALLOWS },
    storage: () => ({ body: { Id: "1", Key: "k" }, status: 200 }),
    tables: { ats_candidates: [], ats_cv_intake_events: [], ats_whatsapp_question_prompts: [], ats_whatsapp_screening_questions: [], au_v_canonical_areas: [] },
  };
  const role = "talent_acquisition_specialist";
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const { form } = (await (await applyFormGet(new Request(`https://phoenix.example.test/api/public/apply?role=${role}`))).json()) as {
        form: { fields: Array<{ key: string; kind: string; required: boolean; options?: Array<{ value: string }> }> };
      };
      const send = async (email: string) => {
        const body = new FormData();
        body.set("role", role);
        body.set("captchaToken", "a-token");
        for (const field of form.fields) if (field.required && field.kind !== "file") body.set(field.key, field.options?.[0].value ?? "15000");
        body.set("full_name", "Sara Example");
        body.set("phone", "01000000000");
        body.set("email", email);
        body.set("cv", new File(["a cv"], "cv.pdf", { type: "application/pdf" }));
        const response = await applyFormPost(new Request("https://phoenix.example.test/api/public/apply", { body, method: "POST" }));
        return { body: (await response.json()) as { errors?: string[] }, status: response.status };
      };

      const typo = await send("sara@gamil.com");
      assert.equal(typo.status, 400, JSON.stringify(typo.body));
      assert.deepEqual(typo.body.errors, ["sara@gamil.com cannot receive email. Did you mean sara@gmail.com?"], "the applicant is told, in words the website shows as they are");
      assert.deepEqual((await send("sara@example.com")).body.errors, ["sara@example.com cannot receive email. Please check your email address."]);
      assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "🔴 nothing of it is filed, so the corrected form is their first");

      await send("sara@servers-down.example");
      assert.ok(seen.some((entry) => entry.kind === "write" && entry.table === "ats_cv_intake_events"), "🔴 an address nobody could check is taken, never turned away");
    },
    { env: { RECRUITMENT_APPLY_RECAPTCHA_SECRET: "stand-in-secret" }, resets: [forgetMailDomainsForTests] },
  );
}

const BROKEN = "sara@gamil.com";
const text = (body: string, id: string): Row => ({ from: WA_ID, id, text: { body }, timestamp: String(Math.floor(Date.now() / 1000)), type: "text" });
const said = (seen: Seen[]) => sentToApplicant(seen).map((message) => message.text?.body ?? message.interactive?.type ?? "");

/** An applicant half way through the questions, on the typed salary one, whose CV carried a broken address. */
function chat(over: { candidate?: Row; checks?: Row[]; metaRefuses?: "all"; employees?: Row[]; tables?: Record<string, Row[]> } = {}): StandIn {
  const standIn = scene({
    candidate: { email: BROKEN, email_norm: BROKEN, full_name: "Sara Example", ...over.candidate },
    metaRefuses: over.metaRefuses,
    questions: [],
    session: { applied_candidate_id: CANDIDATE_ID, background: "pharmacy", experience: "1_3", job_title_family: "talent_acquisition", step: "salary", updated_at: new Date(Date.now() - 60_000).toISOString() },
  });
  const meta = standIn.outbound!;
  standIn.outbound = (seen, world) => lookupAnswer(seen) ?? meta(seen, world);
  Object.assign(standIn.tables, { [CHECKS]: over.checks ?? [], employees: over.employees ?? [], whatsapp_inbox_messages: [], ...over.tables });
  // The unique index the stand-in does not know: one open question a chat.
  standIn.failWrites = {
    [CHECKS]: (seen) => {
      const row = seen.body as Row;
      const taken = seen.method === "POST" && standIn.tables[CHECKS].some((had) => had.wa_id === row.wa_id && !had.closed_at);
      return taken ? { body: { code: "23505", message: "duplicate key" }, status: 409 } : null;
    },
  };
  return standIn;
}
const askHer = () => askForWorkingEmail({ candidateId: CANDIDATE_ID, phoneNumberId: LINE, waId: WA_ID });
const open = (over: Row = {}): Row => ({ asked_at: new Date(Date.now() - 60_000).toISOString(), bad_email: BROKEN, candidate_id: CANDIDATE_ID, closed_at: null, id: "check-1", outcome: null, times_asked: 1, wa_id: WA_ID, ...over });

async function testTheBotAsks() {
  forgetMailDomainsForTests();
  const asked = chat();
  await run(asked, async (seen) => {
    assert.equal(await askHer(), "asked");
    assert.equal(await askHer(), "already_asked", "🔴 one question for one applicant, whatever is read twice");
    const words = said(seen);
    assert.equal(words.length, 1);
    assert.ok(words[0].includes(BROKEN) && /cannot receive email/.test(words[0]) && !words[0].includes("{email}"), "it names the address it read");
    assert.equal(asked.tables[SESSIONS][0].step, "salary", "🔴 the question they are on is untouched");
  });

  const atOnce = chat();
  await run(atOnce, async (seen) => {
    assert.deepEqual((await Promise.all([askHer(), askHer()])).sort(), ["already_asked", "asked"]);
    assert.equal(said(seen).length, 1, "🔴 one file read twice at the same moment asks once");
  });
  const answeredBefore = chat({ checks: [open({ closed_at: new Date().toISOString(), outcome: "not_saved" })] });
  await run(answeredBefore, async (seen) => {
    assert.equal(await askHer(), "already_asked");
    assert.equal(said(seen).length, 0, "🔴 an applicant asked before is not asked again by their next CV");
  });

  for (const [why, standIn] of Object.entries({
    archived: chat({ candidate: { archived_at: "2026-12-20T10:00:00Z" } }),
    "in a chat with HR": chat({ tables: { whatsapp_inbox_messages: [{ contact_wa_id: WA_ID, direction: "outbound", origin: "handset", sent_at: new Date(Date.now() - 3_600_000).toISOString(), sent_by_hr_id: null, template_name: null }] } }),
    hired: chat({ candidate: { status: "hired" } }),
    rejected: chat({ candidate: { status: "rejected" } }),
    "working here": chat({ employees: [{ employment_status: "active", hr_id: "MR-41", mobile_number: "01000000001" }] }),
  })) {
    await run(standIn, async (seen) => {
      assert.equal(await askHer(), "held", why);
      assert.equal(said(seen).length, 0, `🔴 nobody ${why} is asked`);
    });
  }
  await run(chat({ candidate: { email: "sara@gmail.com" } }), async (seen) => {
    assert.equal(await askHer(), "email_works");
    assert.equal(said(seen).length, 0, "somebody whose address works hears nothing");
  });
  const refused = chat({ metaRefuses: "all" });
  await run(refused, async () => {
    assert.equal(await askHer(), "not_sent");
    assert.equal(refused.tables[CHECKS][0].outcome, "not_sent", "a question that never left does not wait for an answer");
  });
  const yesterday = chat({ checks: [open({ asked_at: new Date(Date.now() - 25 * 3_600_000).toISOString(), candidate_id: "somebody-else" })] });
  await run(yesterday, async () => {
    assert.equal(await askHer(), "asked", "yesterday's silence does not stop the next CV on the same phone");
    assert.equal(yesterday.tables[CHECKS][0].outcome, "no_answer");
  });
}

async function testTheAnswer() {
  const answered = chat({ checks: [open()] });
  await run(answered, async (seen) => {
    const first = await deliver({ messages: [text("My email is sara@gmail.com.", "wamid.1")] });
    assert.deepEqual(first.outcomes, ["email_saved"]);
    assert.equal(answered.tables.ats_candidates[0].email, "sara@gmail.com", "🔴 the record has the working address");
    assert.equal(answered.tables[CHECKS][0].outcome, "saved");
    assert.deepEqual(said(seen), ["Thank you. We received your email address: sara@gmail.com"]);
    assert.equal(answered.tables[SESSIONS][0].expected_salary, null, "🔴 the address is never saved as their salary");
    assert.equal(answered.tables[SESSIONS][0].step, "salary", "and the salary question is still open");
  });

  const wrongAgain = chat({ checks: [open()] });
  await run(wrongAgain, async (seen) => {
    assert.deepEqual((await deliver({ messages: [text("sara@gmial.com", "wamid.1")] })).outcomes, ["email_asked_again"]);
    assert.deepEqual((await deliver({ messages: [text("sara@gmial.com", "wamid.2")] })).outcomes, ["email_asked_again"]);
    assert.deepEqual((await deliver({ messages: [text("sara@gmial.com", "wamid.3")] })).outcomes, ["email_still_wrong"]);
    assert.equal(said(seen).length, 2, "asked twice more, never without end");
    assert.ok(said(seen)[0].includes("sara@gmial.com"), "about the address they just sent");
    assert.equal(wrongAgain.tables.ats_candidates[0].email, BROKEN, "a broken address never replaces another");
  });

  const corrected = chat({ candidate: { email: "sara.example@gmail.com" }, checks: [open()] });
  await run(corrected, async () => {
    assert.deepEqual((await deliver({ messages: [text("sara@gmail.com", "wamid.1")] })).outcomes, ["email_not_saved"]);
    assert.equal(corrected.tables.ats_candidates[0].email, "sara.example@gmail.com", "🔴 a correction HR already made stands");
  });

  const taken = chat({ checks: [open()] });
  taken.failWrites = { ats_candidates: { body: { code: "23505", message: "duplicate key" }, status: 409 } };
  await run(taken, async () => {
    assert.deepEqual((await deliver({ messages: [text("sara@gmail.com", "wamid.1")] })).outcomes, ["email_not_saved"], "another candidate's address is never taken from them");
    assert.equal(taken.tables[CHECKS][0].new_email, "sara@gmail.com", "and what they sent is kept");
  });

  const notAsked = chat();
  await run(notAsked, async (seen) => {
    const outcome = (await deliver({ messages: [text("15000", "wamid.1")] })).outcomes[0];
    assert.match(outcome, /^classify_(completed|advanced)$/, "everything else typed goes to the questions as before");
    assert.equal(seen.filter((entry) => entry.table === CHECKS).length, 0, "without even reading this table");
  });

  for (const [message, address] of [
    ["sara@gmail.com", "sara@gmail.com"],
    ["  Sara@Gmail.com. ", "sara@gmail.com"],
    ["ايميلي sara@gmail.com", "sara@gmail.com"],
    ["*sara_adel@gmail.com*", "sara_adel@gmail.com"],
    ["sara@gmail.com or omar@gmail.com", null],
    ["15000", null],
    [`Dear team, I worked for six years as a pharmacist and trainer in Mansoura and Cairo and I would be glad to join. Write to sara@gmail.com`, null],
  ] as const) assert.equal(emailAnswerIn(message), address, message);
}

/** The worker itself: a CV whose record is filed already, so what is watched is only what comes after the read. */
async function testTheWorkerAsks() {
  const file = (historical: boolean): StandIn => {
    const standIn = chat();
    const before = standIn.outbound!;
    standIn.outbound = (seen, world) => {
      if (seen.target === "files.example.test") return { body: new TextEncoder().encode("a cv"), status: 200 };
      if (seen.method === "GET" && seen.target === "graph.facebook.com") return { body: { mime_type: "application/pdf", url: "https://files.example.test/cv" }, status: 200 };
      return before(seen, world);
    };
    const payload = {
      caption: null, contactName: "Sara", deliveredToDisplayNumber: null, deliveredToPhoneNumberId: LINE, filename: "cv.pdf", forwarded: false, from: WA_ID,
      historical, kind: "whatsapp", mediaId: "media-1", messageType: "document", mimeType: "application/pdf", sourceContext: null, userId: null, username: null, wamid: "wamid.cv",
    };
    const waiting = [{ attempts: 1, channel: "whatsapp", created_at: new Date().toISOString(), id: "queue-1", max_attempts: 5, payload, provider_message_id: "wamid.cv" }];
    standIn.rpc = { ...standIn.rpc, claim_next_inbound_intake: () => waiting.splice(0, 1) };
    standIn.tables.ats_inbound_intake_queue = [{ ...waiting[0] }];
    standIn.tables.ats_cv_intake_events = [{ candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: new Date().toISOString(), id: "event-1", outcome: "candidate_created", provider_message_id: "wamid.cv" }];
    standIn.failWrites = {
      ...standIn.failWrites,
      ats_cv_intake_events: (seen) => (seen.method === "POST" ? { body: { code: "23505", message: "duplicate key" }, status: 409 } : null),
    };
    return standIn;
  };
  const live = file(false);
  await run(live, async (seen) => {
    assert.equal((await drainInboundIntake(1)).results[0]?.status, "done");
    assert.equal(live.tables[CHECKS].length, 1, "🔴 the worker asks once the CV is read");
    assert.ok(said(seen).some((words) => words.includes(BROKEN)));
  });
  const replayed = file(true);
  await run(replayed, async (seen) => {
    await drainInboundIntake(1);
    assert.equal(writesTo(seen, CHECKS).length, 0, "🔴 a replay of an old chat asks nobody");
  });
}

export async function runApplicantEmailTests() {
  await testWhichAddressesWork();
  await testTheCareersForm();
  await testTheBotAsks();
  await testTheAnswer();
  await testTheWorkerAsks();
}
