/**
 * Prospection — which places of the open map a medical rep is shown, and what each one is. Pure: the loader
 * (`scripts/prospect-places/load.ts`) runs it over the whole file once a release, and the test calls it directly.
 *
 * The open map files everything medical in one box, and its own tag is often wrong (a pharmacy as an outpatient clinic,
 * a doctor's rooms as a hospital). So THE PLACE'S OWN NAME DECIDES: what it is, and what it treats when it says so. Its tag
 * is asked only what a doctor or a clinic treats, and only when the name is silent about it.
 *
 * 🔒 AND A SILENT NAME IS LOOKED UP, NEVER SHOWN AS "NOT STATED" (owner, 28 Dec 2026). What was proven of a place, by its
 * own website or page or by a doctors' directory, is kept by its map id in `scripts/prospect-places/proven-specialities.json`.
 *
 * 🔴 ONLY WHAT OUR LINES VISIT. A dentist, a laboratory, a pharmacy, a beauty or eye centre, a physiotherapist and a
 * gynaecologist are left out here, never hidden on the screen.
 */

import { DOCTOR_SPECIALITIES } from "@/lib/phoenix-crm/speciality-list";

export type ProspectKind = "clinic" | "doctor" | "hospital";
export type ProspectSpeciality = (typeof DOCTOR_SPECIALITIES)[number];

/** What was proven of a place whose name is silent: its speciality, several of them, or that no rep of ours visits it. */
export type ProvenAnswer = ProspectSpeciality | "not_for_us" | "several";
export type ProvenAnswers = Readonly<Record<string, ProvenAnswer>>;

export type OpenPlaceRow = {
  address: string | null;
  category: string | null;
  confidence: number | null;
  emails?: string[] | null;
  id: string;
  lat: number;
  lon: number;
  name: string | null;
  phones: string[] | null;
  town: string | null;
  websites?: string[] | null;
};

export type SortedPlace = {
  address: string | null;
  confidence: number;
  id: string;
  kind: ProspectKind;
  lat: number;
  lon: number;
  name: string;
  phone: string | null;
  speciality: ProspectSpeciality | null;
};

/** Below this the map itself doubts the place is there; measured, those pins sat a median 6.7 km from the real door. */
export const OPEN_PLACE_LEAST_CONFIDENCE = 0.5;
/** This many places on the very same point is a town's own pin, given to whoever typed no address. */
export const OPEN_PLACE_SAME_POINT_MOST = 7;
const SAME_PLACE_METRES = 300;

/** One spelling of a name for matching: no marks, one alef, one yaa, one haa, spaces for everything else. */
export function foldPlaceName(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u0652\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const NOT_FOR_US =
  /اصدقاء مستشف|علاقات العامه|تثقيف|بيطر|حيوان|صيدلي|معمل|معامل|مختبر|تحاليل|اشعه|اسنان|سنان|هوليود|بصريات|نظارات|عيون|رمد|ليزك|تجميل|ليزر|تخسيس|نحافه|سمنه|تغذيه|طبيعي|تاهيل|تخاطب|سماعات|اطراف صناعيه|مستلزمات|مستحضرات|شركه|تامين|اكاديمي|كليه|جامعه (?!.*مستشف)|معهد فني|نقابه|شعر|بشره|جلديه|نساء|توليد|عقم|خصوب|انابيب|حقن مجهري|عظام|مفاصل|عمود فقري|غضروف|اورام|علاج الالم|حجامه|اعشاب|اسعاف|تمريض|دار مسنين|رعايه مسنين|عياده الكترونيه|سياحه|تدريب|كورس|\b(?:vet|veterinary|pharmac\w*|labs?|laborator\w*|radiolog\w*|scans?|x ?ray|dent\w*|orthodon\w*|teeth|asnan|smile|optic\w*|eyes?|vision|lasik|ophthal\w*|cosmet\w*|plastic|aesthet\w*|beauty|pretty|glow|body|laser|slim\w*|diet\w*|nutrition\w*|physio\w*|physical therapy|rehab\w*|speech|hearing|prosthe\w*|suppl\w*|equipment|company|insurance|academy|college|faculty|syndicate|spa|hair|skin|derma\w*|gyn\w*|obstet\w*|fertility|ivf|women|ortho\w*|spine|joint|bone|oncolog\w*|cancer|pain|herbal|ambulance|nursing|travel|training|courses?|gym|fitness)\b/;

/** Said by nobody a rep visits, and missed by the words above for years: read one by one on 28 Dec 2026. */
const NOT_FOR_US_EITHER = /مجهري|صحه المراه|جنه المراه|نقل الدم|بنك الدم|مساج|\b(?:biomedical|massage|knee|shoulder|sports? medic\w*|infertility|maxillofacial|animal|pets?|\w*dental|\w*dentist)\b/;
/** Ruled out by these only while his name says nothing of what he treats: a heart doctor may see critical cases too. */
const SILENT_AND_NOT_FOR_US = /احتياجات|النحل|رعايه (?:ال)?مركزه|(?:ال)?حالات (?:ال)?حرجه|\b(?:hyperbaric|wellness|wellbeing|implants?|ladies|fetal)\b/;

/**
 * His email and website often say it when his name does not ("omar.dentalclinic.com"). Only long words that are inside no
 * other: "ent" is in "center" and "uro" in "europe".
 */
const ADDRESS_NOT_FOR_US = /dental|dentist|orthodon|ortho(?:ped|paed)|spine|lasik|eyecent|eyeclinic|derma|skinc|gyne|gynec|obstet|womenc|womensh|\bivf|ivf\b|fertilit|oncolog|physio(?!log)|slimming|cosmetic|plasticsurg|plasticclinic|beautyclinic|radiolog|poultry/;
const ADDRESS_SPECIALITIES: ReadonlyArray<readonly [RegExp, ProspectSpeciality]> = [
  [/neuro-?surg/, "Neuro Surgery"],
  [/neurolog/, "Neurology"],
  [/pa?ediatric|drpedia|pediaclinic/, "Pediatrics"],
  [/gastroclinic|gastroenter/, "Gastroenterologist"],
  [/urolog/, "Urology"],
  [/psychiatr/, "Psychiatry"],
  [/cardiolog/, "Cardiology"],
  [/diabet/, "Internal Medicine"],
];

const CATEGORY_NOT_FOR_US =
  /maxillofac|endodon|periodon|perinatal|occupational_therapy|osteopath|home_health|biomedical|dent|orthodon|laborator|cosmet|dermatolog|plastic|suppl|appliance|physical_therapy|physio|vision|eye|optomet|optic|ophthal|lasik|obstet|gynec|fertil|reproduct|matern|midwi|oncolog|orthop|podiat|chiro|naturo|acupunct|speech|psychotherapy|counsel|food|massage|hair|spa|veterin|pharmac|insurance|school|research|blood|ambulance|nursing|hospice|sleep|sport|weight|diet|nutrition|prosth|hearing|audio|radiolog|imaging|diagnos|paternity|tattoo|medical_service_organization/;

/** Two words that together are one speciality of their own, asked first: a surgeon of the brain is not a neurologist. */
const PAIRED_WORDS: ReadonlyArray<readonly [RegExp, ProspectSpeciality]> = [
  [/(?:مخ|اعصاب|عصبيه).*(?:اطفال)|اطفال.*(?:مخ|اعصاب)|p(?:a)?ediatric neuro/, "Neuropedia"],
  [/جراح\S*(?: \S+){0,3} (?:ال|وال|و)?(?:مخ|اعصاب)|neuro ?surg/, "Neuro Surgery"],
  [/قسطر\S* (?:ال)?اوعيه/, "Vascular Surgery"],
];

/** One word, one speciality. A name that says two keeps the FIRST, as the reps' own lists do (`speciality-list.ts`). */
const SPECIALITY_WORDS: ReadonlyArray<readonly [RegExp, ProspectSpeciality]> = [
  [/حضان|nicu|neonat|حديثي الولاده/, "NICU"],
  [/اطفال|p(?:a)?ediatr|\bkids?\b|\bchild/, "Pediatrics"],
  [/(?:^| )(?:ال|لل|وال)?(?:انف|اذن|حنجره)(?: |$)|\bent\b|ear nose|otolaryng/, "ENT"],
  [/نفسي|ادمان|psych|addiction/, "Psychiatry"],
  [/(?:^| )(?:ال|لل|وال|و)?(?:مخ|اعصاب)(?: |$)|neuro/, "Neurology"],
  [/صدر|رئه|تنفسي|\bchest\b|pulmon|respirat|asthma/, "Chest"],
  [/اوعيه (?:ال)?دمويه|دوالي|vascular|\bvein/, "Vascular Surgery"],
  [/(?:^| )(?:ال|لل|وال|و)?قلب(?: |$)|قسطره|cardi|\bheart\b/, "Cardiology"],
  [/مسالك|ذكوره|urolog|androlog/, "Urology"],
  [/جهاز هضمي|الهضمي|كبد|gastro|hepat|\bliver\b|digestive/, "Gastroenterologist"],
  [/(?:^| )(?:ال|لل|وال|و)?(?:كلي|كلوي)(?: |$)|nephro|\bkidney|\brenal\b|dialysis/, "Nephrology"],
  [/حميات|متوطنه|tropical|fever/, "Tropical Medicine"],
  [/باطن|سكر|غدد|روماتيزم|internal med|internist|diabet|endocrin|rheumat/, "Internal Medicine"],
];

/** Said only when nothing more particular is: "جراحه مسالك" is a urologist. */
const BROAD_WORDS: ReadonlyArray<readonly [RegExp, ProspectSpeciality]> = [
  [/جراح|\bsurg/, "General Surgery"],
  [/ممارس|طب الاسره|طبيب الاسره|general practi|family (?:medicine|doctor|practice)/, "General Practitioner"],
  // Everybody who operates has an endoscope (الاذن, المسالك, الجراحه العامه): it names a man's work only when it stands alone.
  [/مناظير/, "Gastroenterologist"],
];

const SPECIALITY_CATEGORIES: ReadonlyArray<readonly [RegExp, ProspectSpeciality]> = [
  [/pediatric/, "Pediatrics"],
  [/ear_nose/, "ENT"],
  [/neurolog/, "Neurology"],
  [/psychiatr/, "Psychiatry"],
  [/pulmon/, "Chest"],
  [/cardio/, "Cardiology"],
  [/urolog/, "Urology"],
  [/gastro|hepat/, "Gastroenterologist"],
  [/nephro/, "Nephrology"],
  [/vascular/, "Vascular Surgery"],
  [/internal_medicine|endocrin|rheumat|diabet/, "Internal Medicine"],
  [/family_practice|general_pract/, "General Practitioner"],
];

const SAYS_HOSPITAL = /مستشف|\bhospitals?\b/;
const SAYS_DOCTOR = /(?:^| )(?:د|ا د|اد|ا م د|دكتور\S*|الدكتور\S*|dr|prof|doctor|استاذ|استشاري|اخصائي)(?: |$)/;
const SAYS_CLINIC = /عياد|مركز|مجمع|مستوصف|وحده|\bclinics?\b|cent(?:er|re)|polyclinic|medical/;
/** A place that says it holds many doctors: a general one, as a general hospital is. */
const SAYS_GENERAL = /عيادات|مجمع|تخصص|مستوصف|طبي|وحده|صحي|صحه|شامل|poly ?clinic|specialized clinics|medical (?:cent(?:er|re)|complex)/;
/** Words that say only what a place is: a name made of nothing else names nobody. */
const KIND_WORDS = new Set(
  "مستشفي المستشفي عياده العياده عيادات العيادات مركز المركز مجمع المجمع طبي الطبي طبيه الطبيه وحده الوحده صحه الصحه الصحي الصحيه تخصصي التخصصي التخصصيه تخصصيه خاص الخاص عام العام د دكتور دكتوره الدكتور الدكتوره طب ال في من و hospital clinic clinics center centre medical the dr doctor health care general private specialized".split(" "),
);

function specialityOf(folded: string, category: string): ProspectSpeciality | null {
  for (const [words, speciality] of PAIRED_WORDS) if (words.test(folded)) return speciality;
  let first: { at: number; speciality: ProspectSpeciality } | null = null;
  for (const [words, speciality] of SPECIALITY_WORDS) {
    const at = folded.search(words);
    if (at >= 0 && (first === null || at < first.at)) first = { at, speciality };
  }
  if (first) return first.speciality;
  for (const [words, speciality] of BROAD_WORDS) if (words.test(folded)) return speciality;
  for (const [tag, speciality] of SPECIALITY_CATEGORIES) if (tag.test(category)) return speciality;
  return null;
}

/** What a hospital can be given to alone: a children's, a psychiatric or a heart hospital is not everybody's visit. */
const HOSPITAL_OF_ONE: ReadonlySet<ProspectSpeciality> = new Set(["Cardiology", "Chest", "ENT", "Nephrology", "Neuro Surgery", "Neurology", "NICU", "Pediatrics", "Psychiatry", "Urology", "Vascular Surgery"]);

/**
 * The one speciality a hospital is named for, or null for a general one. Fever, liver and day-surgery hospitals stay
 * general: on 25 Dec 2026 all three lines had them on their lists.
 */
function hospitalSpecialityOf(folded: string): ProspectSpeciality | null {
  const named = [...PAIRED_WORDS, ...SPECIALITY_WORDS].filter(([words]) => words.test(folded)).map(([, speciality]) => speciality);
  if (named.length === 0 || named.some((speciality) => !HOSPITAL_OF_ONE.has(speciality))) return null;
  const speciality = specialityOf(folded, "");
  // A kidney hospital is a urologist's house too, and he is the one a line of ours visits.
  return speciality === "Nephrology" ? "Urology" : speciality;
}

function kindOf(folded: string): ProspectKind | null {
  const hospitalAt = folded.search(SAYS_HOSPITAL);
  const doctorAt = folded.search(SAYS_DOCTOR);
  const clinicAt = folded.search(SAYS_CLINIC);
  // "مستشفي دكتور يسري" is a hospital; "عياده دكتور احمد بمستشفي السلام" is his rooms.
  if (hospitalAt >= 0 && (doctorAt < 0 || hospitalAt <= doctorAt) && (clinicAt < 0 || hospitalAt <= clinicAt)) return "hospital";
  if (doctorAt >= 0) return "doctor";
  if (clinicAt >= 0) return "clinic";
  if (hospitalAt >= 0) return "hospital";
  // 🔴 A name that says nothing medical is out, whatever the tag: read one by one on 25 Dec 2026, 143 stood on their tag
  // alone and most were shops, a hotel and a billiards cafe.
  return specialityOf(folded, "") ? "doctor" : null;
}

/** An Egyptian number as it is dialled here, or null: a foreign or broken one helps nobody at a door. */
export function egyptPhone(phones: readonly string[] | null): string | null {
  for (const raw of phones ?? []) {
    const digits = raw.replace(/\D/g, "").replace(/^0{0,2}20/, "0").replace(/^00/, "0");
    if (/^01[0125]\d{8}$/.test(digits) || /^0(?!1)\d{8,9}$/.test(digits)) return digits;
  }
  return null;
}

function tidy(value: string | null): string | null {
  const text = (value ?? "").replace(/https?:\S+/g, " ").replace(/\\n|[\r\n\t]+/g, " ").replace(/\uFFFD/g, "").replace(/\s+/g, " ").replace(/^[\s\-،,.:]+|[\s\-،,:]+$/g, "").trim();
  return text || null;
}

/**
 * One open place as Prospection shows it, or null when it is not for a rep. A null speciality is a general hospital, a
 * general clinic, or a doctor nobody has proven yet: he is kept so he can be looked up, and never leaves the server.
 */
export function sortOpenPlace(row: OpenPlaceRow, proven: ProvenAnswers = {}): SortedPlace | null {
  const confidence = row.confidence ?? 0;
  const name = tidy((row.name ?? "").split(/\\n|\n/)[0]);
  const category = row.category ?? "";
  if (!name || name.length > 120 || confidence < OPEN_PLACE_LEAST_CONFIDENCE) return null;
  const folded = foldPlaceName(name);
  if (NOT_FOR_US.test(folded) || NOT_FOR_US_EITHER.test(folded)) return null;
  if (folded.split(" ").filter((word) => word.length > 1 && !KIND_WORDS.has(word)).length === 0) return null;
  let kind = kindOf(folded);
  if (!kind) return null;
  let speciality = kind === "hospital" ? hospitalSpecialityOf(folded) : specialityOf(folded, category);
  if (kind !== "hospital" && !speciality) {
    const answer = proven[row.id];
    const addresses = [...(row.emails ?? []), ...(row.websites ?? [])].join(" ").toLowerCase();
    if (answer === "not_for_us") return null;
    // Several doctors under one doctor's name is a clinic.
    if (answer === "several") kind = "clinic";
    else if (answer) speciality = answer;
    else {
      // The tag and the addresses rule a place out only while nothing else says what it treats.
      if (SILENT_AND_NOT_FOR_US.test(folded) || CATEGORY_NOT_FOR_US.test(category) || ADDRESS_NOT_FOR_US.test(addresses)) return null;
      speciality = ADDRESS_SPECIALITIES.find(([words]) => words.test(addresses))?.[1] ?? null;
      // A clinic that says neither what it treats nor that it is a general one is nobody's visit.
      if (!speciality && kind === "clinic" && !SAYS_GENERAL.test(folded)) return null;
    }
  }
  const address = [tidy(row.address), tidy(row.town)].filter((part): part is string => Boolean(part));
  return {
    address: address.length === 2 && address[0].includes(address[1]) ? address[0] : address.join(", ") || null,
    confidence,
    id: row.id,
    kind,
    lat: Number(row.lat.toFixed(6)),
    lon: Number(row.lon.toFixed(6)),
    name,
    phone: egyptPhone(row.phones),
    speciality,
  };
}

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot((b.lat - a.lat) * 111_320, (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
}

/** The whole file: sorted, a town's own pin left out, and a place listed twice kept once, the surer one. */
export function sortOpenPlaces(rows: readonly OpenPlaceRow[], proven: ProvenAnswers = {}): SortedPlace[] {
  const atPoint = new Map<string, number>();
  const pointOf = (row: { lat: number; lon: number }) => `${row.lat.toFixed(5)},${row.lon.toFixed(5)}`;
  for (const row of rows) atPoint.set(pointOf(row), (atPoint.get(pointOf(row)) ?? 0) + 1);
  const kept = new Map<string, SortedPlace[]>();
  const sorted = rows
    .filter((row) => (atPoint.get(pointOf(row)) ?? 0) <= OPEN_PLACE_SAME_POINT_MOST)
    .map((row) => sortOpenPlace(row, proven))
    .filter((place): place is SortedPlace => place !== null)
    .sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
  for (const place of sorted) {
    const key = placeWords(place.name).sort().join(" ");
    const same = kept.get(key) ?? [];
    if (same.some((other) => metres(other, place) < SAME_PLACE_METRES)) continue;
    kept.set(key, [...same, place]);
  }
  return [...kept.values()].flat().sort((a, b) => a.id.localeCompare(b.id));
}

/** The words of a name that say who or which one, folded, without what the place is or treats. */
export function placeWords(name: string): string[] {
  return [...new Set(foldPlaceName(name).split(" "))].filter((word) => word.length > 1 && !KIND_WORDS.has(word));
}
