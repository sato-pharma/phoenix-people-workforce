// Arabic -> English words, so a message typed in Egyptian Arabic finds the same memory an English one
// finds. The owner writes both, and writes English words in Arabic letters ("بوتنشال", "كوتشنج").
// Every note and module keyword is in English. Built 2026-12-16 from the words in his own messages.
// Key: any spellings, separated by spaces (normalised by norm() below). Value: the English words.
// Add a word here when an Arabic message misses its module; `--explain "<message>"` shows what matched.
const G = {
  'مرتب مرتبات راتب رواتب قبض': 'salary payroll', 'خصم خصومات جزاء جزاءات': 'deduction payroll', 'اعتراض اعتراضات': 'dispute',
  'بيسلب بايسلب بايرول': 'payslip payroll', 'حافز حوافز انسنتيف انسنتف': 'incentive', 'تارجت تارجتات تارجيت': 'target attribution',
  'مبيعات سيلز بيع': 'sales', 'تقفيل تقفيله كلوزنج كلوزينج': 'monthly closing', 'ويكلي': 'weekly', 'اتشيفمنت اتشيفمينت': 'achievement',
  'موزع موزعين ديستريبيوتر ديستريبيوترز': 'distributor source of sales', 'مابينج ماب': 'master map', 'نورمالايزر': 'normalizer',
  'بريك بريكات بركه بركات': 'brick', 'تريتوري': 'territory', 'منطقه مناطق': 'area territory',
  'اوردر اوردرز طلبيه': 'order', 'دايركت مباشر': 'direct', 'ايصال ايصالات دفاتر وصل': 'receipt book receipt', 'ساتوسليم': 'satoslim',
  'تامين': 'insurance medical insurance', 'تشغيله تشغيلات خامات': 'production planning raw material', 'جواموسين': 'guamusin', 'كيس اكياس': 'sachet',
  'زياره زيارات فيزيت فيزت': 'visit phoenix crm', 'مندوب مندوبين مندوبه ريب ريبس': 'rep', 'ميديكال': 'medical',
  'صيدليه صيدليات فارمسي': 'pharmacy', 'عميل عملا عملاء كاستمر كستمر كاستمرز': 'customer', 'بوتنشال بوتينشال': 'potential customer potential',
  'فاليديشن فاليديشنز فالديشن فاليديت فيريفاي': 'validation signboard', 'يافطه لافته': 'signboard validation', 'لوكيشن موقع': 'location',
  'عياده عيادات': 'clinic place checks', 'مستشفي مستشفيات': 'hospital', 'روشته روشتات': 'prescription customer potential',
  'دكتور دكاتره دكتوره اطباء طبيب': 'doctor', 'ليسته ليست قايمه': 'list', 'بلان خطه': 'plan', 'كوتشنج كوتشينج': 'coaching field coaching',
  'سكيل مهاره': 'skill coaching', 'تدريب ترينينج': 'training coaching', 'دابل': 'double visit', 'كول': 'call rate', 'كي بي اي': 'kpi',
  'ماركتنج ماركتينج تسويق': 'marketing request', 'فينيو': 'venue', 'ريكويست': 'request', 'برودكت برودكتس منتج منتجات': 'product',
  'توظيف تعيين مرشح مرشحين كانديديت': 'recruitment candidate', 'انترفيو مقابله': 'interview', 'اوفر': 'offer letter',
  'وظيفه وظايف وظائف': 'job post', 'عقد عقود': 'contract', 'موظف موظفين موظفه': 'employee', 'استقاله استقالتي': 'resignation',
  'تجربه بروبيشن': 'probation', 'اجازه اجازات': 'vacation annual leave', 'رصيد': 'leave balance', 'حضور انصراف بصمه غياب': 'attendance',
  'اذن ازن اكسكيوز': 'excuse', 'مصاريف مصروفات اكسبنس بدل': 'expenses', 'سفر ماموريه تذكره': 'outstation trip', 'كاليندر': 'calendar',
  'عيد اعياد': 'national holidays', 'هيكل اورجانوجرام': 'organogram', 'مدير مديرين مديره مانجر': 'manager', 'قانون': 'labour law',
  'ايميل ايميلات ميل': 'email', 'تليجرام تلجرام': 'telegram', 'نوتيفيكيشن اشعار اشعارات تنبيهات': 'notification', 'واتساب واتس': 'whatsapp',
  'موافقه موافقات ابروفال ابروف': 'approval approver', 'صلاحيه صلاحيات': 'permission access control', 'باسورد': 'password', 'لوجن': 'login',
  'تابلت تابلتات': 'tablet', 'بورتال': 'portal', 'داشبورد': 'dashboard', 'ريبورت ريبورتس تقرير تقارير': 'report',
  'يقظه': 'pharmacovigilance', 'جوده كواليتي': 'quality aegis', 'ايجيس': 'aegis', 'فاروس': 'pharos', 'تفتيش مفتش': 'inspection pharos',
  'داتابيز داتابيس': 'database', 'سيرفر': 'server', 'ديبلوي بروداكشن': 'deploy production', 'ابلود رفع': 'upload', 'داتا بيانات': 'data',
  'ميموري ذاكره': 'memory', 'سيشن سيشنز سيشنات': 'session', 'كلود': 'claude', 'لابتوب': 'laptop', 'بطيء بطي': 'slow',
  'سبير': 'spare laptop', 'ديسكتوب': 'desktop app', 'سكرين': 'screenshot', 'برانش': 'branch', 'كرون': 'cron',
  'يوسج ليميت': 'usage limit', 'كومبريشن': 'compaction', 'فيديو فيديوهات فيلم': 'video film', 'صوت اصوات': 'voice', 'صوره صور': 'photo',
  'لوجو': 'logo', 'ايدنتيتي هويه': 'identity', 'ديزاين تصميم': 'design', 'بوست بوستات': 'post', 'بيزنس': 'business', 'ريفيو': 'review',
  'سوس': 'sos source of sales', 'فينيكس': 'phoenix', 'ساتو': 'sato', 'اوفيس': 'office', 'باكدج كاشف': 'package', 'شهاده شهادات': 'certificate',
  'اسكندريه': 'alexandria', 'صعيد': 'upper egypt', 'قيمه': 'el qema', 'كارت': 'card', 'رانك رانكس': 'phoenix ranks',
  'فورم': 'form', 'اكسل شيت': 'excel sheet', 'سيستم': 'system', 'شاشه صفحه': 'page screen', 'سعر اسعار': 'price', 'روي': 'marketing roi',
};

export const norm = (s) => String(s || '').normalize('NFKC').replace(/[ً-ْـ]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');

const MAP = new Map();
for (const [k, v] of Object.entries(G)) for (const w of norm(k).split(' ')) MAP.set(w, v);

const PREFIX = ['وبال', 'وال', 'بال', 'فال', 'كال', 'ال', 'ولل', 'لل', 'هال', 'و', 'ف', 'ب', 'ل', 'ك'];
const SUFFIX = ['اتهم', 'اته', 'هم', 'نا', 'ها', 'ك', 'ي', 'ه'];

/** English words for one Arabic word: as written, then without its article, joined letter or ending. */
export function lookup(word) {
  const w = norm(word);
  if (MAP.has(w)) return MAP.get(w);
  const stems = [w, ...PREFIX.filter((p) => w.startsWith(p) && w.length - p.length >= 3).map((p) => w.slice(p.length))];
  for (const s of stems) if (MAP.has(s)) return MAP.get(s);
  for (const s of stems) {
    for (const e of SUFFIX) {
      if (!s.endsWith(e) || s.length - e.length < 3) continue;
      const t = s.slice(0, -e.length);
      if (MAP.has(t)) return MAP.get(t);
      if (MAP.has(`${t}ه`)) return MAP.get(`${t}ه`);
    }
  }
  return '';
}

/** Arabic ready to look up. "انف واذن" is the doctor's specialty (ENT), not a leave permit. */
export const plainArabic = (text) => norm(text).replace(/انف\s*و?\s*اذن/g, ' ');

/** The English words a message's Arabic stands for, in order ("" when it has none). */
export function toEnglish(text) {
  const out = [];
  for (const w of plainArabic(text).match(/[ء-ي]{3,}/g) || []) { const e = lookup(w); if (e) out.push(e); }
  return out.join(' ');
}
