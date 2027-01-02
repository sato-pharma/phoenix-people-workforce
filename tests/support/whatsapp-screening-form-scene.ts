import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { POST as receiveWebhook } from "../../app/api/webhooks/whatsapp/route.ts";
import { invalidateAutoReplyCache } from "../../src/lib/recruitment/inbound/whatsapp-auto-replies-store.ts";
import { handleClassifyReply, resetAreaCacheForTests } from "../../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { screeningFormName } from "../../src/lib/recruitment/inbound/whatsapp-form-definition.ts";
import { resetScreeningFormIds } from "../../src/lib/recruitment/inbound/whatsapp-form-publish.ts";
import { handleScreeningFormReply } from "../../src/lib/recruitment/inbound/whatsapp-form-session.ts";
import { invalidateQuestionPromptCache } from "../../src/lib/recruitment/inbound/whatsapp-question-prompts-store.ts";
import { invalidateScreeningQuestionCache } from "../../src/lib/recruitment/inbound/whatsapp-screening-questions-session.ts";
import { resetRecruitmentSettingsCache } from "../../src/lib/recruitment/recruitment-settings-db.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./postgrest-stand-in.ts";

// One applicant's conversation and the one-page form it sends, for the two test files that drive it.

export const WA_ID = "201000000001";
/** The HR handset, the line that hires. */
export const LINE = "477586495433549";
/** +20 10 98500699, Satoslim's since 2 Jan 2027: no job chat starts on it. */
export const SATOSLIM_LINE = "1319071451278873";
export const CANDIDATE_ID = "22222222-2222-4222-8222-222222222222";
export const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const APP_SECRET = "stand-in-app-secret";
export const FORM_ID = "form-1";
export const SESSIONS = "ats_whatsapp_classification_sessions";

const ENV = {
  RECRUITMENT_WHATSAPP_CLASSIFY_ENABLED: "true",
  WHATSAPP_ACCESS_TOKEN: "stand-in-token",
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_INBOX_HANDSET_PHONE_NUMBER_ID: LINE,
  WHATSAPP_INBOX_RECRUITMENT_PHONE_NUMBER_ID: SATOSLIM_LINE,
  WHATSAPP_PHONE_NUMBER_ID: SATOSLIM_LINE,
};

const RESETS = [
  resetAreaCacheForTests,
  invalidateAutoReplyCache,
  invalidateQuestionPromptCache,
  resetRecruitmentSettingsCache,
  resetScreeningFormIds,
  invalidateScreeningQuestionCache,
];

export const question = (key: string, sort: number, over: Row = {}): Row => ({
  applies_to_role_families: ["medical_rep"],
  body_text: `Question ${key}?`,
  end_on: null,
  id: key,
  is_active: true,
  kind: "tappable",
  options: [
    { title: "Yes", value: "yes" },
    { title: "No", value: "no" },
  ],
  question_key: key,
  show_if: null,
  sort_order: sort,
  ...over,
});

export const GOODBYE = "This role needs someone in Cairo. Thank you.";
export const QUESTIONS = [
  question("car", 1),
  question("cairo", 2, { end_on: { message: GOODBYE, values: ["no"] } }),
  question("notice", 3, { body_text: "What is your notice period?\n\nSend it as a normal message, in weeks.", kind: "free_text", options: null }),
];

/**
 * A time in this chat, which began two days before the test runs. Never a written-down date: Phoenix treats a chat as
 * over after a month without a word, so a chat dated 22 Dec 2026 would have turned these tests red on 21 Jan 2027.
 */
const CHAT_BEGAN = Date.now() - 2 * 86_400_000;
export const chatTime = (clock: string, daysLater = 0): string =>
  `${new Date(CHAT_BEGAN + daysLater * 86_400_000).toISOString().slice(0, 10)}T${clock}Z`;

export function scene(
  over: {
    session?: Row;
    candidate?: Row;
    questions?: Row[];
    enabled?: boolean;
    /** Meta refuses the form, or everything. */
    metaRefuses?: "form" | "all";
    formOnMeta?: Row[];
  } = {},
): StandIn {
  return {
    outbound: (seen) => {
      if (seen.target !== "graph.facebook.com") return null;
      const body = seen.body as { type?: string; interactive?: { type?: string } } | null;
      if (seen.method === "GET") return { body: { data: over.formOnMeta ?? [{ id: FORM_ID, name: screeningFormName(), status: "PUBLISHED" }] }, status: 200 };
      if (over.metaRefuses === "all" || (over.metaRefuses && body?.interactive?.type === "flow")) {
        return { body: { error: { code: 131009, message: "Parameter value is not valid" } }, status: 400 };
      }
      return { body: { messages: [{ id: "wamid.sent" }] }, status: 200 };
    },
    rpc: { ats_merge_screening_answer: () => null },
    tables: {
      [SESSIONS]: [
        {
          applied_at: null, applied_candidate_id: null, area_name: null, area_other_text: null, background: null,
          background_other_text: null, completed_at: null, cv_wamid: "wamid.cv", expected_salary: null, experience: null,
          extra_answers: {}, extra_current_question_key: null, form_answered_at: null, form_sent_at: null,
          form_waiting: false, id: SESSION_ID, job_title_family: null, job_title_other_text: null,
          last_prompt_wamid: null, phone_number_id: LINE, region_code: null, region_other_text: null,
          started_at: chatTime("10:00:00"), step: "job_title", updated_at: chatTime("10:00:00"), wa_id: WA_ID,
          ...over.session,
        },
      ],
      ats_candidates: over.candidate ? [{ answer_marks: {}, archived_at: null, id: CANDIDATE_ID, screening_extra_answers: {}, status: "new", ...over.candidate }] : [],
      ats_cv_intake_events: [],
      ats_recruitment_settings: [{ key: "whatsapp_form_enabled", value: over.enabled ?? true }],
      ats_whatsapp_auto_replies: [],
      ats_whatsapp_outbound_messages: [],
      ats_whatsapp_question_prompts: [],
      ats_whatsapp_screening_questions: [...(over.questions ?? QUESTIONS)],
      employees: [],
      au_v_canonical_areas: [
        { area_name: "Nasr City", code_region_code: "CA", is_active: true, sort_order: 1 },
        { area_name: "Heliopolis", code_region_code: "CA", is_active: true, sort_order: 2 },
      ],
    },
  };
}

type Sent = { type: string; text?: { body: string }; interactive?: { type: string; action: Record<string, never>; body: { text: string } } };
export const sentToApplicant = (seen: Seen[]): Sent[] =>
  seen
    .filter((entry) => entry.kind === "outbound" && entry.target === "graph.facebook.com" && entry.method === "POST")
    .map((entry) => entry.body as Sent)
    .filter((body) => body && "type" in body && ["text", "interactive"].includes(body.type));
export const kinds = (seen: Seen[]) => sentToApplicant(seen).map((message) => message.interactive?.type ?? message.type);
export const row = (standIn: StandIn) => standIn.tables[SESSIONS][0];
export const formData = (seen: Seen[]) => {
  const flow = sentToApplicant(seen).find((message) => message.interactive?.type === "flow");
  assert.ok(flow, "the form was sent");
  return (flow.interactive!.action as unknown as { parameters: { flow_id: string; flow_token: string; flow_action_payload: { data: Record<string, unknown> } } }).parameters;
};

export const run = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) =>
  withPostgrestStandIn(standIn, body, { env: ENV, resets: RESETS });

export const chooseMedicalRep = () => handleClassifyReply({ phoneNumberId: LINE, rowId: "phx:job_title:medical_rep", waId: WA_ID });

export const ANSWERS = {
  area: "Nasr City", background: "pharmacy", experience: "1_3", flow_token: `phx-screening:${SESSION_ID}`,
  gate_choice: "yes", gate_key: "cairo", q1_choice: "no", q1_key: "car", q2_key: "notice", q2_text: "Two weeks",
  region: "CA", salary: "12000 to 15000",
};
export const WAITING = { extra_current_question_key: null, form_sent_at: chatTime("10:01:00"), form_waiting: true, job_title_family: "medical_rep", step: "background" };
export const sendBack = (values: Record<string, unknown>, senderKeys = [WA_ID], sentAt?: string) =>
  handleScreeningFormReply({ phoneNumberId: LINE, responseJson: JSON.stringify(values), senderKeys, sentAt });


/** One delivery from Meta, signed, through the webhook itself. */
export async function deliver(value: Row): Promise<{ status: number; outcomes: string[] }> {
  const body = JSON.stringify({
    entry: [{ changes: [{ value: { contacts: [{ profile: { name: "Test" }, wa_id: WA_ID }], metadata: { phone_number_id: LINE }, ...value } }] }],
  });
  const signature = `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}`;
  const response = await receiveWebhook(
    new Request("http://localhost/api/webhooks/whatsapp", { body, headers: { "x-hub-signature-256": signature }, method: "POST" }),
  );
  const answer = (await response.json()) as { outcomes: Array<{ outcome: string }> };
  return { outcomes: answer.outcomes.map((entry) => entry.outcome), status: response.status };
}

/** A filled-in form as Meta delivers it. */
export const formMessage = (values: Row, id = "wamid.form", sentAt = "2025-12-22T10:40:00Z"): Row => ({
  from: WA_ID,
  id,
  interactive: { nfm_reply: { body: "Sent", name: "flow", response_json: JSON.stringify(values) }, type: "nfm_reply" },
  timestamp: String(Date.parse(sentAt) / 1000),
  type: "interactive",
});
