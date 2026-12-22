// Recruitment / ATS — the ONE-PAGE SCREENING FORM inside WhatsApp (a "WhatsApp Flow"), its design.
//
// Owner, 22 Dec 2026: "all screening questions on one form inside WhatsApp … build it". The role stays
// one tap in the chat (it files the person and decides the questions); everything after it comes on
// this form.
//
// ONE GENERIC FORM, FILLED BY EACH MESSAGE. A published WhatsApp form can never be edited, only
// replaced, while the owner rewords, adds and retires questions on the Screening Questions screen at
// any time. So the published form holds no question of ours: it is a set of empty places, and every
// message sent carries the words, the answers and which places to show (whatsapp-form-data.ts). His
// edit is on the next applicant's form with nothing to publish.
//
// THREE PAGES, ONLY AS MANY AS NEEDED. Page 1 is the built-in questions plus the first question whose
// answer can end the application; pages 2 and 3 are the other questions. The button at the foot of a
// page finishes the form when nothing follows, or when the ending answer was chosen.
//
// PURE. The name carries a fingerprint of the design, so a changed design is a new form on Meta and an
// applicant is never sent data an older form does not understand.

import { createHash } from "node:crypto";

export const FORM_PAGE_ONE = "PAGE_ONE";
export const FORM_PAGE_TWO = "PAGE_TWO";
export const FORM_PAGE_THREE = "PAGE_THREE";

/** Ordinary question places per page, and in all. The busiest role (Personnel) needs 13. */
export const FORM_SLOTS_PER_PAGE = 8;
export const FORM_SLOT_COUNT = FORM_SLOTS_PER_PAGE * 2;

/** WhatsApp's own limits on the form's parts. */
export const FORM_OPTION_TITLE_MAX = 30;
export const FORM_OPTION_DESCRIPTION_MAX = 300;
export const FORM_TEXT_ANSWER_MAX = 200;

/** The id of the "not listed" answer on background, region and area. */
export const FORM_OTHER_ID = "other";

type Json = Record<string, unknown>;

const OPTION_ITEMS = {
  type: "object",
  properties: { description: { type: "string" }, id: { type: "string" }, title: { type: "string" } },
} as const;

const EXAMPLE_OPTIONS = [
  { description: "", id: "a", title: "First answer" },
  { description: "", id: "b", title: "Second answer" },
];

const text = (example: string): Json => ({ __example__: example, type: "string" });
const flag = (example: boolean): Json => ({ __example__: example, type: "boolean" });
const options = (): Json => ({ __example__: EXAMPLE_OPTIONS, items: OPTION_ITEMS, type: "array" });

/** Data on page 1 is read from every page, so nothing has to be handed from one page to the next. */
const fromPageOne = (field: string) => `\${screen.${FORM_PAGE_ONE}.data.${field}}`;
/** The same field, named the way WhatsApp insists on from the page that owns it. */
const dataFor = (page: 1 | 2 | 3, field: string) => (page === 1 ? `\${data.${field}}` : fromPageOne(field));
const answerOn = (page: string, field: string) => `\${screen.${page}.form.${field}}`;

/** The names of one numbered place's fields. The gate is place "gate". */
export function slotNames(slot: number | "gate") {
  const base = slot === "gate" ? "gate" : `q${slot}`;
  return {
    choice: `${base}_choice`,
    key: `${base}_key`,
    options: `${base}_options`,
    showChoice: `${base}_show_choice`,
    showText: `${base}_show_text`,
    text: `${base}_text`,
    title: `${base}_title`,
    show: `${base}_show`,
  };
}

function slotData(slot: number): Json {
  const names = slotNames(slot);
  return {
    [names.key]: text(`question_${slot}`),
    [names.options]: options(),
    [names.show]: flag(slot === 1),
    [names.showChoice]: flag(slot === 1),
    [names.showText]: flag(false),
    [names.title]: text("A question"),
  };
}

function slotComponents(slot: number): Json[] {
  const names = slotNames(slot);
  return [
    {
      "font-weight": "bold",
      text: fromPageOne(names.title),
      type: "TextBody",
      visible: fromPageOne(names.show),
    },
    {
      "data-source": fromPageOne(names.options),
      label: fromPageOne("word_choose"),
      name: names.choice,
      required: fromPageOne(names.showChoice),
      type: "RadioButtonsGroup",
      visible: fromPageOne(names.showChoice),
    },
    {
      label: fromPageOne("word_answer"),
      "max-length": FORM_TEXT_ANSWER_MAX,
      name: names.text,
      required: fromPageOne(names.showText),
      type: "TextArea",
      visible: fromPageOne(names.showText),
    },
  ];
}

const slotsOnPage = (page: 2 | 3): number[] =>
  Array.from({ length: FORM_SLOTS_PER_PAGE }, (_, index) => index + 1 + (page === 3 ? FORM_SLOTS_PER_PAGE : 0));

/** The answers a finished form sends back from the pages filled in so far. */
function answersPayload(pages: 1 | 2 | 3): Json {
  const payload: Json = {};
  for (const field of [
    "background",
    "background_other",
    "region",
    "region_other",
    "area",
    "area_other",
    "experience",
    "salary",
    "gate_choice",
  ]) {
    payload[field] = pages === 1 ? `\${form.${field}}` : answerOn(FORM_PAGE_ONE, field);
  }
  payload.gate_key = dataFor(pages, "gate_key");
  for (const page of [2, 3] as const) {
    if (page > pages) break;
    for (const slot of slotsOnPage(page)) {
      const names = slotNames(slot);
      const screen = page === 2 ? FORM_PAGE_TWO : FORM_PAGE_THREE;
      payload[names.key] = fromPageOne(names.key);
      const here = page === pages;
      payload[names.choice] = here ? `\${form.${names.choice}}` : answerOn(screen, names.choice);
      payload[names.text] = here ? `\${form.${names.text}}` : answerOn(screen, names.text);
    }
  }
  return payload;
}

const sendButton = (pages: 1 | 2 | 3): Json => ({
  label: dataFor(pages, "word_send"),
  "on-click-action": { name: "complete", payload: answersPayload(pages) },
  type: "Footer",
});

const continueButton = (from: 1 | 2, next: string): Json => ({
  label: dataFor(from, "word_continue"),
  "on-click-action": { name: "navigate", next: { name: next, type: "screen" }, payload: {} },
  type: "Footer",
});

function builtInComponents(): Json[] {
  const heading = (title: string, show: string): Json => ({
    "font-weight": "bold",
    text: `\${data.${title}}`,
    type: "TextBody",
    visible: `\${data.${show}}`,
  });
  const dropdown = (name: string, show: string): Json => ({
    "data-source": `\${data.${name}_options}`,
    label: "${data.word_choose}",
    name,
    required: `\${data.${show}}`,
    type: "Dropdown",
    visible: `\${data.${show}}`,
  });
  // Shown only when "not listed" was chosen. The expression reads the answer as it is chosen.
  const typed = (name: string, max: number, when: string): Json => ({
    label: "${data.word_answer}",
    "max-chars": max,
    name,
    required: when,
    type: "TextInput",
    visible: when,
  });
  return [
    heading("background_title", "background_show"),
    dropdown("background", "background_show"),
    typed("background_other", 80, `\`\${form.background} == '${FORM_OTHER_ID}'\``),
    heading("region_title", "region_show"),
    // Choosing a region hands the area list its answers: each region's row carries them.
    dropdown("region", "region_show"),
    typed("region_other", 80, `\`\${form.region} == '${FORM_OTHER_ID}'\``),
    heading("area_title", "area_show"),
    dropdown("area", "area_list_show"),
    typed("area_other", 80, `\`\${data.area_typed_show} || (\${form.area} == '${FORM_OTHER_ID}')\``),
    heading("experience_title", "experience_show"),
    {
      "data-source": "${data.experience_options}",
      label: "${data.word_choose}",
      name: "experience",
      required: "${data.experience_show}",
      type: "RadioButtonsGroup",
      visible: "${data.experience_show}",
    },
    heading("gate_title", "gate_show"),
    {
      "data-source": "${data.gate_options}",
      label: "${data.word_choose}",
      name: "gate_choice",
      required: "${data.gate_show}",
      type: "RadioButtonsGroup",
      visible: "${data.gate_show}",
    },
    heading("salary_title", "salary_show"),
    {
      label: "${data.word_answer}",
      "max-chars": 60,
      name: "salary",
      required: "${data.salary_show}",
      type: "TextInput",
      visible: "${data.salary_show}",
    },
  ];
}

const REGION_EFFECT = {
  type: "object",
  properties: {
    name: { const: "update_data" },
    payload: {
      type: "object",
      properties: {
        area_list_show: { type: "boolean" },
        area_options: { items: OPTION_ITEMS, type: "array" },
        area_show: { type: "boolean" },
        area_title: { type: "string" },
        area_typed_show: { type: "boolean" },
      },
    },
  },
} as const;

const GATE_EFFECT = {
  type: "object",
  properties: {
    name: { const: "update_data" },
    payload: { type: "object", properties: { gate_stops: { type: "boolean" } } },
  },
} as const;

/** What choosing an answer to the ending question does: page 1 finishes the form, or carries on. */
export const gateEffect = (stops: boolean) => ({ name: "update_data", payload: { gate_stops: stops } }) as const;

function pageOneData(): Json {
  const data: Json = {
    area_list_show: flag(false),
    area_options: options(),
    area_show: flag(false),
    area_title: text("Which area?"),
    area_typed_show: flag(false),
    background_options: options(),
    background_show: flag(true),
    background_title: text("What did you graduate in?"),
    experience_options: options(),
    experience_show: flag(true),
    experience_title: text("How many years of experience do you have?"),
    gate_key: text("question_gate"),
    gate_options: {
      __example__: [
        { description: "", id: "yes", "on-select-action": gateEffect(false), title: "Yes" },
        { description: "", id: "no", "on-select-action": gateEffect(true), title: "No" },
      ],
      items: { type: "object", properties: { ...OPTION_ITEMS.properties, "on-select-action": GATE_EFFECT } },
      type: "array",
    },
    gate_show: flag(true),
    gate_stops: flag(false),
    gate_title: text("Are you based in Cairo?"),
    page_two_is_last: flag(false),
    page_one_is_last: flag(false),
    region_options: {
      __example__: [
        {
          description: "",
          id: "a",
          "on-select-action": {
            name: "update_data",
            payload: {
              area_list_show: true,
              area_options: EXAMPLE_OPTIONS,
              area_show: true,
              area_title: "Which area inside the first region?",
              area_typed_show: false,
            },
          },
          title: "First region",
        },
      ],
      items: {
        type: "object",
        properties: { ...OPTION_ITEMS.properties, "on-select-action": REGION_EFFECT },
      },
      type: "array",
    },
    region_show: flag(true),
    region_title: text("Which region?"),
    salary_show: flag(true),
    salary_title: text("What salary are you looking for?"),
    word_answer: text("Your answer"),
    word_choose: text("Choose one"),
    word_continue: text("Continue"),
    word_send: text("Send my answers"),
    word_title: text("Your application"),
  };
  for (let slot = 1; slot <= FORM_SLOT_COUNT; slot += 1) Object.assign(data, slotData(slot));
  return data;
}

function layout(children: Json[]): Json {
  return { children, type: "SingleColumnLayout" };
}

/** The whole form, as Meta stores it. */
export function screeningFormJson(): Json {
  return {
    // Said outright: WhatsApp works the page order out from the Continue buttons, but not from a button
    // inside a condition, and Meta's own check passes a form whose Continue then fails on the phone.
    routing_model: {
      [FORM_PAGE_ONE]: [FORM_PAGE_TWO],
      [FORM_PAGE_TWO]: [FORM_PAGE_THREE],
      [FORM_PAGE_THREE]: [],
    },
    screens: [
      {
        data: pageOneData(),
        id: FORM_PAGE_ONE,
        layout: layout([
          ...builtInComponents(),
          {
            condition: "${data.page_one_is_last} || ${data.gate_stops}",
            else: [continueButton(1, FORM_PAGE_TWO)],
            then: [sendButton(1)],
            type: "If",
          },
        ]),
        terminal: true,
        title: "${data.word_title}",
      },
      {
        data: {},
        id: FORM_PAGE_TWO,
        layout: layout([
          ...slotsOnPage(2).flatMap(slotComponents),
          {
            condition: fromPageOne("page_two_is_last"),
            else: [continueButton(2, FORM_PAGE_THREE)],
            then: [sendButton(2)],
            type: "If",
          },
        ]),
        terminal: true,
        title: fromPageOne("word_title"),
      },
      {
        data: {},
        id: FORM_PAGE_THREE,
        layout: layout([...slotsOnPage(3).flatMap(slotComponents), sendButton(3)]),
        terminal: true,
        title: fromPageOne("word_title"),
      },
    ],
    version: "7.3",
  };
}

/** The form's name on Meta. A changed design gets a new name, so it is published as a new form. */
export function screeningFormName(): string {
  const fingerprint = createHash("sha256").update(JSON.stringify(screeningFormJson())).digest("hex").slice(0, 10);
  return `phoenix_screening_${fingerprint}`;
}
