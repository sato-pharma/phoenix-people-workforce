import assert from "node:assert/strict";

import {
  areaMenu,
  backgroundMenu,
  experienceMenu,
  jobTitleMenu,
  parseClassifyRowId,
  regionMenu,
  type ClassifyMenu,
} from "../src/lib/recruitment/inbound/whatsapp-classify-menus.ts";
import { typedListAnswer } from "../src/lib/recruitment/inbound/whatsapp-typed-list-answer.ts";

// A list answered in words. Most of these are what applicants really typed under a list and got silence for
// (production, August to December 2026). Null is not a loss: they get the list again.

const AREAS = {
  AB: ["Alex Center", "Alex East", "Alex West", "Behira 1", "Behira 2"],
  CA: ["Cairo East 1", "Cairo East 2", "Cairo West", "Down town", "Heliopolis", "Nasr City"],
  D1: ["Gharbia 1 (Tanta)", "Gharbia 2 (Mahalla)", "Kafr El-Sheikh 1", "Kafr El-Sheikh 2", "Menoufia 1", "Menoufia 2"],
  D2: ["Dakahlia 1", "Dakahlia 2", "Dakahlia 3", "Port said - Domiat"],
  D3: ["Qalubeya", "Sharkia 1", "Sharkia 2", "Suez", "Ismailia"],
  GZ: ["Beni Suef", "Dokki - Mohandseen - Bolak", "Fayoum", "Giza - Giza Centers", "Haram - Faisal", "Helwan-Maadi", "October -Zayed"],
  OT: ["Aswan", "Hurgada", "Luxor", "New Valley", "Red Sea", "South Sinai"],
  UE: ["Assuit 1", "Assuit 2", "Minia 1", "Minia 2", "Qena 1", "Qena 2", "Sohag1", "Sohag2"],
} as const;
type Region = keyof typeof AREAS;
const areaRows = new Map((Object.keys(AREAS) as Region[]).map((region) => [region as string, areaMenu(region, AREAS[region]).rows]));

type Asked = Pick<ClassifyMenu, "body" | "rows" | "step">;
const extra = (body: string, titles: string[]): Asked => ({ body, rows: titles.map((title) => ({ id: `phx:extra:q:${title}`, title })), step: "extra" });
const named = (menu: Asked, text: string) => {
  const row = typedListAnswer(text, menu, areaRows);
  return row === null ? null : (parseClassifyRowId(row)?.value ?? row.split(":").at(-1));
};

const READ: Array<[string, Asked, Record<string, string | null>]> = [
  ["region", regionMenu(), {
    Cairo: "CA", "القاهرة": "CA", "I live in Cairo": "CA", "Nasr city": "CA", Mansoura: "D2", "المنصورة": "D2", Tanta: "D1", "طنطا": "D1",
    "Delta 2": "D2", "upper egypt": "UE", "6 october": "GZ", "Giza or october": "GZ", "Alex east or center": "AB", Hurghada: "OT",
    "My region is not listed": "other",
    // Two regions, a refusal, a sentence, a word that is not a place, and a town the company and the map put in two regions.
    "Cairo , Giza": null, "not Cairo": null, "Upper Egypt fayoum to assuit": null, "Medical rep Cairo": null, "Any region": null, delta: null,
    Others: null, other: null, Riyadh: null, Helwan: null, "Cairo?": null, "انا بعت السي في فيه كل المعلومات": null, "": null, "🙏": null,
  }],
  ["area", areaMenu("GZ", AREAS.GZ), {
    Fayoum: "Fayoum", Haram: "Haram - Faisal", "Haram or Faisal": "Haram - Faisal", Dokki: "Dokki - Mohandseen - Bolak", maadi: "Helwan-Maadi",
    October: "October -Zayed", "My area is not listed": "other", Giza: null, "All Giza": null, "Haram or Dokki": null,
  }],
  ["area", areaMenu("UE", AREAS.UE), { "Sohag 1": "Sohag1", Sohag: null, Assiut: null, "نجع حمادي": null }],
  ["area", areaMenu("D1", AREAS.D1), { Tanta: "Gharbia 1 (Tanta)", "Gharbia 1": "Gharbia 1 (Tanta)", "Kafr El Sheikh": null }],
  ["degree", backgroundMenu(), {
    "Faculty of pharmacy Cairo university": "pharmacy", "صيدلة": "pharmacy", "كلية الصيدلة جامعة القاهرة": "pharmacy", "Bachelor of science": "science",
    "I graduated from the Faculty of Veterinary Medicine": "vet", "طب اسنان": "dentistry", "طب": "medicine", Other: "other",
    "bachelor of science in pharmacy": null, "computer science": null, "applied medical sciences": null, "Pharmacy student": null, commerce: null,
  }],
  ["experience", experienceMenu(), {
    "4": "3_5", "٤ سنين": "3_5", "9years": "gt_5", "2 Years and half": "1_3", "2 سنه ونص": "1_3", "سنتين": "1_3", "1 year and 6 months": "1_3",
    "6 months": "lt_1", "3-5": "3_5", "1 to 3 years": "1_3", "fresh graduate": "fresh", "I have 7 years of experience": "gt_5",
    // On the edge of two bands, more than it says, two numbers, an age, a price.
    "3 years": null, "3": null, "5+": null, "more than 4 years": null, "2 or 4 years": null, "21": null, "36 years old": null, "15K": null, "no experience": null, "0": null,
  }],
  ["age", extra("How old are you?", ["Under 25", "25 to 29", "30 to 34", "35 to 39", "40 or older"]), {
    "23": "Under 25", "25": "25 to 29", "عمري 28": "25 to 29", "36 years old": "35 to 39", "43": "40 or older", "29.5": null, "15K": null,
  }],
  ["how many people", extra("How many people have you led?", ["None yet", "1 to 5", "6 to 10", "11 to 20", "More than 20"]), {
    "5": "1 to 5", "25": "More than 20", "4 years": null, "20+": null,
  }],
  ["when", extra("When could you start?", ["Immediately", "Within 2 weeks", "About 1 month", "2 months or more"]), {
    immediately: "Immediately", "within 2 weeks": "Within 2 weeks", "42": null, "Within one week": null, "2 weeks": null,
  }],
  ["yes or no", extra("Do you own a car?", ["Yes", "Not yet, planning to", "No"]), { yes: "Yes", "ايوه": "Yes", "لا": "No", "not yet": null }],
  ["yes, and more", extra("Do you live there?", ["Yes, I live there", "No, but I can move", "No"]), { yes: "Yes, I live there", no: "No" }],
  ["neither", extra("Have you used one?", ["Yes, every day", "Some exposure", "Never"]), { yes: null, no: null, never: "Never" }],
  ["the role list", jobTitleMenu(), { Other: "other", "medical representative": "medical_rep", pharmacist: null }],
];

export function runWhatsAppTypedListAnswerTests(): void {
  for (const [question, menu, answers] of READ) {
    for (const [typed, row] of Object.entries(answers)) assert.equal(named(menu, typed), row, `${question}: "${typed}"`);
  }
  assert.equal(named(regionMenu(), `${"Cairo ".repeat(11)}Cairo`), null, "a paragraph is never an answer");
  // A row he hides is on no list, so no word means it.
  const withoutScience: Asked = { ...backgroundMenu(), rows: backgroundMenu().rows.filter((row) => !row.id.endsWith(":science")) };
  assert.equal(named(withoutScience, "science"), null);
}
