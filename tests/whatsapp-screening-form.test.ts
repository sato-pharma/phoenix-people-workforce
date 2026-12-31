import assert from "node:assert/strict";

import { handleClassifyText, resumeClassification } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { formQuestionText, parseSubmittedForm } from "../src/lib/recruitment/inbound/whatsapp-form-data.ts";
import { FORM_SLOT_COUNT, screeningFormJson, screeningFormName } from "../src/lib/recruitment/inbound/whatsapp-form-definition.ts";
import { publishScreeningFormOnEveryLine } from "../src/lib/recruitment/inbound/whatsapp-form-publish.ts";
import {
  resolveScreeningFormWords,
  SCREENING_FORM_WORDS,
  screeningFormWordsToStore,
} from "../src/lib/recruitment/inbound/whatsapp-form-words.ts";
import { conversationProgress, type WhatsAppApplicantSession } from "../src/lib/recruitment/whatsapp-applicants.ts";
import { splitSatoslimDelivery } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import {
  chatTime, ANSWERS,
  chooseMedicalRep,
  deliver,
  FORM_ID,
  formData,
  formMessage,
  GOODBYE,
  kinds,
  LINE,
  row,
  run,
  scene,
  sendBack,
  sentToApplicant,
  SESSION_ID,
  SESSIONS,
  WA_ID,
  WAITING,
} from "./support/whatsapp-screening-form-scene.ts";

// The one-page screening form inside WhatsApp (owner, 22 Dec 2026), driven through the bot's own functions:
// what is sent, what is saved when it comes back, and that the chat still asks whenever the form cannot.

export async function runWhatsAppScreeningFormTests(): Promise<void> {
  // ── The role is chosen: one form, and nothing else ──
  const chosen = scene();
  await run(chosen, async (seen) => {
    assert.equal(await chooseMedicalRep(), "advanced");
    assert.deepEqual(kinds(seen), ["flow"], "one form, and no chat question beside it");
    const { flow_action_payload: payload, flow_id: id, flow_token: token } = formData(seen);
    assert.equal(id, FORM_ID);
    assert.equal(token, `phx-screening:${SESSION_ID}`, "the form names its own conversation");
    const data = payload.data;
    for (const shown of ["background_show", "region_show", "experience_show", "salary_show", "gate_show"]) {
      assert.equal(data[shown], true, `${shown}: a Medical Rep is asked it`);
    }
    assert.equal(data.area_show, false, "no area until a region is chosen");
    const cairo = (data.region_options as Array<{ id: string; "on-select-action": { payload: Record<string, unknown> } }>).find((option) => option.id === "CA");
    assert.deepEqual(
      (cairo!["on-select-action"].payload.area_options as Array<{ id: string }>).slice(0, 2).map((option) => option.id),
      ["Nasr City", "Heliopolis"],
      "choosing a region brings that region's own areas",
    );
    assert.equal(data.gate_key, "cairo", "the question that can end it is on page one");
    assert.deepEqual([data.q1_key, data.q2_key, data.q3_show], ["car", "notice", false], "the rest follow in his order");
    assert.equal(data.q2_title, "What is your notice period?\nIn weeks.", "chat-only instructions are not on a form");
    assert.equal(data.page_two_is_last, true);
  });
  assert.equal(row(chosen).form_waiting, true);
  assert.equal(row(chosen).step, "background", "the chat's next question is held underneath");
  assert.equal(row(chosen).job_title_family, "medical_rep");

  // ── The switch off, or Meta refusing: the chat asks, as it always has ──
  const off = scene({ enabled: false });
  const offSeen = await run(off, async (seen) => {
    await chooseMedicalRep();
    assert.deepEqual(kinds(seen), ["list"], "switched off: the first chat question");
  });
  assert.ok(!offSeen.some((entry) => entry.target === "graph.facebook.com" && entry.method === "GET"), "switched off: Meta is not asked for a form");
  const refused = scene({ metaRefuses: "form" });
  await run(refused, async (seen) => {
    await chooseMedicalRep();
    assert.deepEqual(kinds(seen), ["flow", "list"], "a form that could not go out is replaced by the chat question");
  });
  assert.equal(row(refused).form_waiting, false);
  assert.equal(row(refused).form_sent_at, null, "a form that never went out is not counted as sent");

  // ── They write instead of opening it ──
  const allButSalary = { area_name: "Nasr City", background: "pharmacy", experience: "1_3", region_code: "CA" };
  const wrote = scene({ session: { ...WAITING, ...allButSalary, step: "salary" } });
  await run(wrote, async (seen) => {
    assert.equal(await handleClassifyText({ phoneNumberId: LINE, text: "I can't open it", waId: WA_ID }), "asked_in_chat");
    assert.deepEqual(kinds(seen), ["text"], "the chat asks the question it was holding");
  });
  assert.equal(row(wrote).expected_salary, null, "words that answer no question are never saved as the salary");
  assert.equal(row(wrote).form_waiting, false);

  // ── The form comes back, through the webhook itself ──
  const back = scene({ session: WAITING });
  await run(back, async (seen) => {
    assert.deepEqual(await deliver({ messages: [formMessage(ANSWERS)] }), { outcomes: ["form_completed"], status: 200 });
    assert.deepEqual(kinds(seen), ["text"], "one closing message");
    assert.match(sentToApplicant(seen)[0].text!.body, /Nasr City/, "it reads their answers back");
    const before = sentToApplicant(seen).length;
    assert.equal(await sendBack({ ...ANSWERS, salary: "99999" }), "already_answered", "a repeat delivery is taken once");
    assert.equal(sentToApplicant(seen).length, before, "and nothing is sent for it");
  });
  const kept = row(back);
  assert.deepEqual(
    [kept.background, kept.region_code, kept.area_name, kept.experience, kept.expected_salary],
    ["pharmacy", "CA", "Nasr City", "1_3", "12000 to 15000"],
  );
  assert.deepEqual(kept.extra_answers, { cairo: "Yes", car: "No", notice: "Two weeks" }, "stored as the chat stores them");
  assert.ok(kept.completed_at, "nothing is left to ask, so the conversation is closed");
  assert.equal(kept.form_waiting, false);

  // ── Nothing is taken on trust ──
  const stranger = scene({ session: WAITING });
  await run(stranger, async () => {
    assert.equal(await sendBack(ANSWERS, ["201999999999"]), "wrong_sender");
  });
  assert.equal(row(stranger).background, null, "another number's form writes nothing");
  assert.equal(row(stranger).form_answered_at, null);

  const partial = scene({ session: WAITING });
  await run(partial, async (seen) => {
    assert.equal(await sendBack({ ...ANSWERS, area: "Aswan", background: "wizardry" }), "advanced");
    assert.deepEqual(kinds(seen), ["list"], "the chat asks for what the form did not answer");
  });
  assert.equal(row(partial).background, null, "an answer that was never offered is dropped");
  assert.equal(row(partial).area_name, null, "so is an area of another region");
  assert.equal(row(partial).step, "background");
  assert.equal(row(partial).expected_salary, "12000 to 15000", "every good answer is kept");

  // ── The ending answer ──
  const ended = scene({ session: WAITING });
  await run(ended, async (seen) => {
    const pageOne = { ...ANSWERS, gate_choice: "no", q1_choice: undefined, q1_key: undefined, q2_key: undefined, q2_text: undefined };
    assert.equal(await sendBack(pageOne), "completed");
    assert.deepEqual(sentToApplicant(seen).map((message) => message.text?.body), [GOODBYE], "his own goodbye, and no more questions");
  });
  assert.deepEqual(row(ended).extra_answers, { cairo: "No" });
  assert.ok(row(ended).completed_at);

  // ── A form sent after WhatsApp's 24 hours closed the conversation still counts ──
  const late = scene({ session: { ...WAITING, completed_at: chatTime("12:00:00", 1), step: "done" } });
  await run(late, async () => assert.equal(await sendBack(ANSWERS), "completed"));
  assert.equal(row(late).area_name, "Nasr City");

  // ── "Ask again": the form carries only what is still missing ──
  const again = scene();
  again.tables[SESSIONS] = [];
  again.tables.ats_candidate_placements = [{ candidate_id: "cand-1", id: "p1" }];
  again.tables.ats_candidates = [{
    applied_for_job_title: "Medical Representative", declared_background: "Pharmacy", declared_expected_salary: null,
    declared_experience: null, declared_role_family: "medical_rep", expected_salary: null, id: "cand-1",
    preferred_area_name: "Heliopolis", preferred_region_code: "CA", preferred_region_name: null,
    screening_extra_answers: { cairo: "Yes" },
  }];
  await run(again, async (seen) => {
    assert.equal(await resumeClassification({ candidateId: "cand-1", phoneNumberId: LINE, waId: WA_ID }), "asked");
    assert.deepEqual(kinds(seen), ["flow"]);
    const { data } = formData(seen).flow_action_payload;
    assert.deepEqual(
      [data.region_show, data.area_show, data.experience_show, data.salary_show, data.gate_show, data.q1_key, data.q2_key],
      [false, false, true, true, false, "car", "notice"],
      "nothing already answered is asked again",
    );
  });
  assert.equal(row(again).form_waiting, true);

  // ── Publishing: created once per account, published, and a refusal names its line ──
  const metaCalls: string[] = [];
  const publishing = scene();
  publishing.outbound = (seen) => {
    const body = seen.body as { flow_json?: string; name?: string } | null;
    metaCalls.push(seen.method === "GET" ? "find" : body?.flow_json ? "create" : "publish");
    if (seen.method === "GET") return { body: { data: [] }, status: 200 };
    if (!body?.flow_json) return { body: { success: true }, status: 200 };
    return metaCalls.filter((call) => call === "create").length === 1
      ? { body: { id: "new-form", validation_errors: [] }, status: 200 }
      : { body: { error: { message: "No permission" } }, status: 403 };
  };
  await run(publishing, async () => {
    const answer = await publishScreeningFormOnEveryLine();
    assert.equal(answer.ready, 1);
    assert.equal(answer.problems.length, 1);
    assert.match(answer.problems[0], /^(Recruitment line|HR handset) \(.+\): No permission$/, "the line it failed on is named");
    assert.equal(metaCalls.filter((call) => call === "publish").length, 1, "only the created one is published");
  });

  // ── The published form ──
  assert.match(screeningFormName(), /^phoenix_screening_[0-9a-f]{10}$/);
  assert.ok(FORM_SLOT_COUNT >= 13, "Personnel, the longest role, fits");
  // Meta's own check passes a form whose Continue button then stops with "Unexpected screen": it cannot
  // see a page change that sits inside a condition, so every one must be named in the page order.
  const design = screeningFormJson() as { routing_model?: Record<string, string[]>; screens: { id: string }[] };
  for (const page of design.screens) {
    const goesTo = [...JSON.stringify(page).matchAll(/"name":"navigate","next":\{"name":"(\w+)"/g)].map((match) => match[1]);
    assert.deepEqual(design.routing_model?.[page.id], goesTo, `${page.id}: the page order names where Continue goes`);
  }

  // ── Wording ──
  assert.equal(formQuestionText("Last question — which shift?"), "Which shift?");
  assert.equal(formQuestionText("How old are you?"), "How old are you?");
  for (const rule of SCREENING_FORM_WORDS) assert.ok(rule.fallback.length <= rule.max, `${rule.key}: the default fits WhatsApp`);
  assert.equal(resolveScreeningFormWords({ open: "x".repeat(21) }).open, "Open the form", "a word Meta would refuse is never sent");
  assert.deepEqual(screeningFormWordsToStore({ open: "Open the form", send: " Submit " }), { problems: [], words: { send: "Submit" } });
  assert.equal(screeningFormWordsToStore({ open: "x".repeat(21) }).problems.length, 1);
  assert.equal(parseSubmittedForm(JSON.stringify({ flow_token: "someone-else" })), null);
  assert.equal(parseSubmittedForm("not json"), null);

  // ── The other readers of a form ──
  const buyerForm = { entry: [{ changes: [{ value: { messages: [{ from: WA_ID, id: "w1", interactive: { nfm_reply: { response_json: "{}" } }, type: "interactive" }, { from: WA_ID, id: "w2", text: { body: "نعم" }, type: "text" }], metadata: { phone_number_id: LINE } } }] }] };
  assert.deepEqual(splitSatoslimDelivery(buyerForm, LINE, new Set([WA_ID])).taken.map((message) => message.wamid), ["w2"], "Satoslim never takes an applicant's form");
  const progress = conversationProgress({ ...(row(scene({ session: { ...WAITING, extra_current_question_key: "car", step: "extra" } })) as unknown as WhatsAppApplicantSession) }, new Map([["car", { bodyText: "Do you have a car?" }]]));
  assert.equal(progress.waitingOn, "The form with the rest of the questions", "a question nobody was asked is not what they wait on");
}
