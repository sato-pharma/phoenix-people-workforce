/**
 * Reading a phone number the way the world's phone plan reads it — Google's libphonenumber rules
 * (libphonenumber-js, "max" metadata, which knows a mobile from a landline).
 *
 * 🔴 SERVER-SIDE ONLY. The metadata is about 145 KB; a "use client" component that imports this file
 * carries all of it to the phone. A client component that only needs the digits folded imports
 * `./digits` instead.
 */
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { westernDigits } from "./digits";

export type PhoneKind = "mobile" | "landline" | "other";

export type ParsedPhone = {
  /** +201012345678 — the one form two copies of the same number always share. */
  e164: string;
  /** 201012345678 — the form WhatsApp (Meta's wa_id) uses: E.164 without the plus. */
  waId: string;
  /** The country the number belongs to, when the plan names one. */
  country: CountryCode | null;
  kind: PhoneKind;
  /** 010 12345678 — written the way a person in that country writes it. */
  national: string;
  /** +20 10 12345678 */
  international: string;
};

/**
 * The number in `value`, or null when it is not a real, dialable number.
 *
 * Accepts local (01012345678, 1012345678), international (+20…, 0020…) and the WhatsApp form with no plus
 * (201012345678), in any digits and with any spaces, dashes, dots or brackets. A local number is read in
 * `defaultCountry`. A 7- or 8-digit Egyptian landline with no area code is NOT a number on its own (it
 * could be in any governorate), so it returns null.
 */
export function parsePhone(value: string | null | undefined, defaultCountry: CountryCode = "EG"): ParsedPhone | null {
  const text = westernDigits(value).trim();
  const digits = text.replace(/\D/g, "");
  if (!digits) return null;
  let candidate: string;
  if (text.startsWith("+")) candidate = `+${digits}`;
  else if (digits.startsWith("00")) candidate = `+${digits.slice(2)}`;
  else if (defaultCountry === "EG" && /^201\d{9}$/.test(digits)) candidate = `+${digits}`; // Meta's wa_id form
  else candidate = digits;
  const phone = parsePhoneNumberFromString(candidate, defaultCountry);
  if (!phone || !phone.isValid()) return null;
  const type = phone.getType();
  const kind: PhoneKind = type === "MOBILE" ? "mobile" : type === "FIXED_LINE" ? "landline" : "other";
  return {
    e164: phone.number,
    waId: phone.number.slice(1),
    country: phone.country ?? null,
    kind,
    national: phone.formatNational(),
    international: phone.formatInternational(),
  };
}

/** An Egyptian mobile number as +201XXXXXXXXX, or null when the text is not one. */
export function egyptianMobile(value: string | null | undefined): string | null {
  const phone = parsePhone(value, "EG");
  return phone && phone.country === "EG" && phone.kind === "mobile" ? phone.e164 : null;
}
