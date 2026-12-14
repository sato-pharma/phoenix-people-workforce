import assert from "node:assert/strict";
import { westernDigits } from "../src/lib/phone/digits.ts";
import { egyptianMobile, parsePhone } from "../src/lib/phone/egypt-phone.ts";
import { normalizePhone } from "../src/lib/recruitment/candidate-matching.ts";
import { normaliseApprovalsPhone } from "../src/lib/approvals-whatsapp/rules.ts";
import { egyptianMobileE164, westernDigits as satoslimWesternDigits } from "../src/lib/satoslim-orders/normalize.ts";

// The Satoslim reader as it stood before it moved onto libphonenumber (14 Dec 2026), kept here only to prove
// the move changed no answer.
function previousEgyptianMobileE164(phone: string): string | null {
  let digits = westernDigits(phone).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("01")) digits = digits.slice(1);
  if (!/^1[0125]\d{8}$/.test(digits)) return null;
  return "+20" + digits;
}

export function runPhoneNumbersTests() {
  // ── The digit fold ──
  assert.equal(westernDigits("٠١٢٢٣٤٥٦٧٨٩"), "01223456789", "Arabic-Indic digits are 0–9");
  assert.equal(westernDigits("۰۱۲۲۳۴۵۶۷۸۹"), "01223456789", "Persian digits are 0–9");
  assert.equal(westernDigits("‏٠١٠‎ 1234"), "010 1234", "invisible direction marks are dropped");
  assert.equal(westernDigits(null), "");
  assert.equal(satoslimWesternDigits, westernDigits, "Satoslim uses the one shared copy, not a second one");

  // ── The cleaners that used to throw Arabic digits away ──
  assert.equal(normalizePhone("٠١٢٢٣٤٥٦٧٨٩"), "201223456789", "a CV phone typed in Arabic digits is kept, not lost");
  assert.equal(normalizePhone("01223456789"), "201223456789", "the Latin spelling lands on the same key");
  assert.equal(normalizePhone("١٢٢٣٤٥٦٧٨٩"), "1223456789", "a bare 10-digit number is still left as typed (no false merge)");
  assert.equal(normaliseApprovalsPhone("٠١٠٤٠٦٣١١٥٥"), "201040631155", "an approvals recipient pasted in Arabic digits is kept");
  assert.equal(normaliseApprovalsPhone("+٢٠ ١٠ ٤٠٦٣ ١١٥٥"), "201040631155");
  assert.equal(normaliseApprovalsPhone("٠٢٢٣٤٥٦٧٨٩"), null, "a Cairo landline is still refused in any digits");

  // ── Reading a number ──
  const mobile = parsePhone("٠١٠ ١٢٣٤ ٥٦٧٨");
  assert.ok(mobile, "a mobile in Arabic digits is read");
  assert.equal(mobile.e164, "+201012345678");
  assert.equal(mobile.waId, "201012345678", "the WhatsApp form is E.164 without the plus");
  assert.equal(mobile.kind, "mobile");
  assert.equal(mobile.country, "EG");
  for (const spelling of ["01012345678", "1012345678", "+20 101 234 5678", "00201012345678", "201012345678", "(010) 1234-5678"]) {
    assert.equal(parsePhone(spelling)?.e164, "+201012345678", `${spelling} is the same handset`);
  }
  const landline = parsePhone("0223456789");
  assert.equal(landline?.kind, "landline", "a Cairo number with its area code is a landline");
  assert.equal(landline?.e164, "+20223456789");
  assert.equal(parsePhone("2345678"), null, "a 7-digit landline with no area code is not a number on its own");
  assert.equal(parsePhone("23456789"), null, "nor is an 8-digit one");
  assert.equal(parsePhone("01312345678"), null, "013 is not an Egyptian range");
  assert.equal(parsePhone(""), null);
  assert.equal(parsePhone("call me"), null);
  assert.equal(parsePhone("+966 50 123 4567")?.country, "SA", "a foreign number keeps its own country");
  assert.equal(egyptianMobile("+966 50 123 4567"), null, "a foreign mobile is not an Egyptian mobile");
  assert.equal(egyptianMobile("0223456789"), null, "a landline is not a mobile");

  // ── Satoslim's reader gives the same answer it gave before the library ──
  const samples = ["", "0", "01012345678", "01112345678", "01212345678", "01512345678", "01312345678", "01412345678",
    "01612345678", "01712345678", "01812345678", "01912345678", "1012345678", "201012345678", "+201012345678",
    "00201112345678", "0020 151 234 5678", "٠١٥٥١٢٣٤٥٦٧", "0223456789", "20223456789", "0101234567", "010123456789",
    "+966501234567", "447700900123", "2012345678901", "01O12345678"];
  for (const sample of samples) {
    assert.equal(egyptianMobileE164(sample), previousEgyptianMobileE164(sample), `"${sample}" reads as it did before`);
  }
}
