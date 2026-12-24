/**
 * The universities the recruitment workspace filters by (owner, 24 Dec 2026: "Build item 114").
 *
 * CVs write one university many ways ("Banha University", "Benha University"), and the database reads every spelling:
 * public.ats_university_keys, whose answer is stored on the candidate as university_keys. This file holds the NAMES of
 * its keys and nothing else, so a spelling is added there and a university in both.
 *
 * Names are the Research Organization Registry's (`ror` is its id at https://ror.org, data under CC0); null = not in it.
 * Helwan and South Valley were renamed in November 2025 (Prime Minister's decree 4329 of 2025), and most CVs still say
 * the old name, so both are printed.
 */
export type University = { ar: string; key: string; name: string; ror: string | null };

export const universities: readonly University[] = [
  { ar: "جامعة عين شمس", key: "ain_shams", name: "Ain Shams University", ror: "00cb9w016" },
  { ar: "أكاديمية أخبار اليوم", key: "akhbar_el_yom", name: "Akhbar El Yom Academy", ror: "0338q3942" },
  { ar: "جامعة الأهرام الكندية", key: "ahram_canadian", name: "Ahram Canadian University", ror: "02t055680" },
  { ar: "جامعة الأزهر", key: "al_azhar", name: "Al-Azhar University", ror: "05fnp1145" },
  { ar: "جامعة الحياة بالقاهرة", key: "al_hayah", name: "Al Hayah University in Cairo", ror: "02yd1e415" },
  { ar: "جامعة السلام بمصر", key: "al_salam", name: "Al Salam University", ror: "012crs830" },
  { ar: "جامعة العلمين الدولية", key: "alamein", name: "Alamein International University", ror: null },
  { ar: "جامعة الإسكندرية", key: "alexandria", name: "Alexandria University", ror: "00mzz1w90" },
  { ar: "جامعة الإسكندرية الأهلية", key: "alexandria_national", name: "Alexandria National University", ror: "02fcvz316" },
  { ar: "الجامعة الأمريكية بالقاهرة", key: "american_cairo", name: "American University in Cairo", ror: "0176yqn58" },
  { ar: "الأكاديمية العربية للعلوم والتكنولوجيا والنقل البحري", key: "arab_academy", name: "Arab Academy for Science, Technology and Maritime Transport", ror: "0004vyj87" },
  { ar: "الجامعة العربية المفتوحة", key: "arab_open", name: "Arab Open University", ror: "037bdd431" },
  { ar: "جامعة العريش", key: "arish", name: "Arish University", ror: "02nzd5081" },
  { ar: "جامعة أسيوط", key: "assiut", name: "Assiut University", ror: "01jaj8n65" },
  { ar: "جامعة أسوان", key: "aswan", name: "Aswan University", ror: "048qnr849" },
  { ar: "جامعة بدر بأسيوط", key: "badr_assiut", name: "Badr University in Assiut", ror: "00wtg0r80" },
  { ar: "جامعة بدر بالقاهرة", key: "badr_cairo", name: "Badr University in Cairo", ror: "04tbvjc27" },
  { ar: "جامعة بني سويف", key: "beni_suef", name: "Beni-Suef University", ror: "05pn4yv70" },
  { ar: "جامعة بني سويف الأهلية", key: "beni_suef_national", name: "Beni-Suef National University", ror: null },
  { ar: "جامعة بنها", key: "benha", name: "Benha University", ror: "03tn5ee41" },
  { ar: "جامعة بنها الأهلية", key: "benha_national", name: "Benha National University", ror: "01eem7e49" },
  { ar: "الجامعة البريطانية في مصر", key: "british", name: "British University in Egypt", ror: "0066fxv63" },
  { ar: "جامعة القاهرة", key: "cairo", name: "Cairo University", ror: "03q21mh05" },
  { ar: "الكلية الكندية الدولية", key: "canadian_college", name: "Canadian International College", ror: "03374t109" },
  { ar: "جامعة العاصمة (حلوان سابقًا)", key: "capital", name: "Capital University (formerly Helwan)", ror: "00h55v928" },
  { ar: "جامعة دمنهور", key: "damanhour", name: "Damanhour University", ror: "03svthf85" },
  { ar: "جامعة دمياط", key: "damietta", name: "Damietta University", ror: "035h3r191" },
  { ar: "جامعة الدلتا للعلوم والتكنولوجيا", key: "delta", name: "Delta University for Science and Technology", ror: "0481xaz04" },
  { ar: "جامعة دراية", key: "deraya", name: "Deraya University", ror: "05252fg05" },
  { ar: "الجامعة المصرية اليابانية للعلوم والتكنولوجيا", key: "egypt_japan", name: "Egypt-Japan University of Science and Technology", ror: "02x66tk73" },
  { ar: "الجامعة المصرية الصينية", key: "egyptian_chinese", name: "Egyptian Chinese University", ror: "01v527c20" },
  { ar: "الجامعة المصرية للتعلم الإلكتروني", key: "egyptian_elearning", name: "Egyptian E-Learning University", ror: "045ms0x79" },
  { ar: "الجامعة المصرية الروسية", key: "egyptian_russian", name: "Egyptian Russian University", ror: "029me2q51" },
  { ar: "جامعة السويدي للتكنولوجيا", key: "elsewedy", name: "ElSewedy University of Technology", ror: "05kay3028" },
  { ar: "جامعة الفيوم", key: "fayoum", name: "Fayoum University", ror: "023gzwx10" },
  { ar: "الجامعة الفرنسية في مصر", key: "french", name: "French University in Egypt", ror: "017n1k193" },
  { ar: "جامعة المستقبل بمصر", key: "future", name: "Future University in Egypt", ror: "03s8c2x09" },
  { ar: "جامعة الجلالة", key: "galala", name: "Galala University", ror: "04x3ne739" },
  { ar: "الجامعة الألمانية بالقاهرة", key: "german", name: "German University in Cairo", ror: "03rjt0z37" },
  { ar: "الجامعة الألمانية الدولية", key: "german_international", name: "German International University", ror: "05j3zem39" },
  { ar: "جامعة هليوبوليس", key: "heliopolis", name: "Heliopolis University", ror: "02tme6r37" },
  { ar: "المعهد التكنولوجي العالي", key: "higher_technological", name: "Higher Technological Institute", ror: "051q8jk17" },
  { ar: "جامعة حورس", key: "horus", name: "Horus University in Egypt", ror: "05qh69251" },
  { ar: "جامعة كفر الشيخ", key: "kafrelsheikh", name: "Kafrelsheikh University", ror: "04a97mm30" },
  { ar: "جامعة الملك سلمان الدولية", key: "king_salman", name: "King Salman International University", ror: "04gj69425" },
  { ar: "جامعات المعرفة الدولية", key: "knowledge_hub", name: "The Knowledge Hub Universities", ror: "00ee8az96" },
  { ar: "جامعة الأقصر", key: "luxor", name: "Luxor University", ror: "035hzws46" },
  { ar: "جامعة المنصورة", key: "mansoura", name: "Mansoura University", ror: "01k8vtd75" },
  { ar: "جامعة المنصورة الأهلية", key: "mansoura_national", name: "Mansoura National University", ror: "03z835e49" },
  { ar: "جامعة المنصورة الجديدة", key: "mansoura_new", name: "New Mansoura University", ror: "05km0w312" },
  { ar: "جامعة مطروح", key: "matrouh", name: "Matrouh University", ror: "006wtk122" },
  { ar: "جامعة المنوفية", key: "menoufia", name: "Menoufia University", ror: "05sjrb944" },
  { ar: "جامعة المنيا", key: "minia", name: "Minia University", ror: "02hcv4z63" },
  { ar: "جامعة مصر الدولية", key: "misr_international", name: "Misr International University", ror: "030vg1t69" },
  { ar: "جامعة مصر للعلوم والتكنولوجيا", key: "misr_science", name: "Misr University for Science and Technology", ror: "05debfq75" },
  { ar: "الأكاديمية الحديثة بالمعادي", key: "modern_academy", name: "Modern Academy in Maadi", ror: "02exeb428" },
  { ar: "جامعة أكتوبر للعلوم الحديثة والآداب", key: "msa", name: "October University for Modern Sciences and Arts", ror: "01nvnhx40" },
  { ar: "الجامعة الحديثة للتكنولوجيا والمعلومات", key: "mti", name: "Modern University for Technology and Information", ror: "00746ch50" },
  { ar: "جامعة النهضة", key: "nahda", name: "Nahda University", ror: "05s29c959" },
  { ar: "أكاديمية القاهرة الجديدة", key: "new_cairo_academy", name: "New Cairo Academy", ror: "0219pnb09" },
  { ar: "جامعة الجيزة الجديدة", key: "new_giza", name: "New Giza University", ror: "05p2jc137" },
  { ar: "جامعة الوادي الجديد", key: "new_valley", name: "New Valley University", ror: "04349ry21" },
  { ar: "جامعة النيل", key: "nile", name: "Nile University", ror: "03cg7cp61" },
  { ar: "معاهد العبور", key: "obour", name: "Obour Institutes", ror: "046ksv218" },
  { ar: "جامعة 6 أكتوبر", key: "october_6", name: "October 6 University", ror: "05y06tg49" },
  { ar: "جامعة 6 أكتوبر التكنولوجية", key: "october_technological", name: "6th of October Technological University", ror: null },
  { ar: "جامعة فاروس بالإسكندرية", key: "pharos", name: "Pharos University in Alexandria", ror: "04cgmbd24" },
  { ar: "جامعة بورسعيد", key: "port_said", name: "Port Said University", ror: "01vx5yq44" },
  { ar: "جامعة قنا (جنوب الوادي سابقًا)", key: "qena", name: "Qena University (formerly South Valley)", ror: "00jxshx33" },
  { ar: "جامعة قنا الأهلية (جنوب الوادي الأهلية سابقًا)", key: "qena_national", name: "Qena National University (formerly South Valley National)", ror: "01tz6xd37" },
  { ar: "أكاديمية السادات للعلوم الإدارية", key: "sadat_academy", name: "Sadat Academy for Management Sciences", ror: "04scnnc07" },
  { ar: "جامعة مدينة السادات", key: "sadat_city", name: "University of Sadat City", ror: "05p2q6194" },
  { ar: "أكاديمية الشروق", key: "shorouk", name: "El Shorouk Academy", ror: "025xjs150" },
  { ar: "جامعة سيناء", key: "sinai", name: "Sinai University", ror: "01dd13a92" },
  { ar: "جامعة سوهاج", key: "sohag", name: "Sohag University", ror: "02wgx3e98" },
  { ar: "جامعة سفنكس", key: "sphinx", name: "Sphinx University", ror: "0568jvs10" },
  { ar: "جامعة السويس", key: "suez", name: "Suez University", ror: "00ndhrx30" },
  { ar: "جامعة قناة السويس", key: "suez_canal", name: "Suez Canal University", ror: "02m82p074" },
  { ar: "جامعة طنطا", key: "tanta", name: "Tanta University", ror: "016jp5b92" },
  { ar: "أكاديمية طيبة", key: "thebes", name: "Thebes Academy", ror: "02fwenk18" },
  { ar: "جامعة الزقازيق", key: "zagazig", name: "Zagazig University", ror: "053g6we49" },
  { ar: "مدينة زويل للعلوم والتكنولوجيا", key: "zewail", name: "Zewail City of Science and Technology", ror: "04w5f4y88" },
];

/** A CV that names a place not on this list, and one that names none. */
export const OTHER_UNIVERSITY = "other";
export const NO_UNIVERSITY = "__missing__";

const byKey = new Map(universities.map((university) => [university.key, university]));

export function isUniversityKey(value: string): boolean {
  return byKey.has(value) || value === OTHER_UNIVERSITY || value === NO_UNIVERSITY;
}

export function universityLabel(key: string): string {
  if (key === OTHER_UNIVERSITY) return "Another university or institute";
  if (key === NO_UNIVERSITY) return "Not on the CV";
  return byKey.get(key)?.name ?? "Another university or institute";
}

/** The Arabic name, for the tile's tooltip. */
export function universityArabicName(key: string): string | undefined {
  return byKey.get(key)?.ar;
}

/**
 * The choices to draw: the ticked ones and every university somebody in this list went to, the most CVs first, then
 * "Another" and "Not on the CV". A ticked one stays even when the other filters leave nobody from it.
 */
export function universityChoices(counts: Partial<Record<string, number>>, chosen: readonly string[]): { key: string; n: number }[] {
  const last = (key: string) => (key === NO_UNIVERSITY ? 2 : key === OTHER_UNIVERSITY ? 1 : 0);
  return [...new Set([...chosen, ...Object.keys(counts)])]
    .filter(isUniversityKey)
    .map((key) => ({ key, n: counts[key] ?? 0 }))
    .filter((choice) => choice.n > 0 || chosen.includes(choice.key))
    .sort((a, b) => last(a.key) - last(b.key) || b.n - a.n || universityLabel(a.key).localeCompare(universityLabel(b.key)));
}
