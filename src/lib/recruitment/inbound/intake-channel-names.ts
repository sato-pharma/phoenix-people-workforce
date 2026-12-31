// The name a person reads for the channel a CV arrived on, in one place.
//
// The intake page grouped any channel it did not list as "other", so the careers website's CVs
// (50 candidates in 30 days) were counted under a word that names nothing, and a website file that was
// held back said "Email" (owner, 23 Dec 2026: "Name the website"). The map is typed by the intake
// service's own list of channels: a new channel without a name here does not compile.
//
// Pure on purpose, with a type-only import, because a client component reads it.

import type { InboundCvChannel } from "@/lib/recruitment/inbound/cv-intake-service";

const INTAKE_CHANNEL_NAMES: Record<InboundCvChannel, string> = {
  email: "Email",
  facebook: "Facebook",
  website: "Careers website",
  whatsapp: "WhatsApp",
};

/** The channel as the counts group it. "other" is only a value the intake service never writes. */
export function intakeChannelKey(value: string | null): InboundCvChannel | "other" {
  return value !== null && Object.hasOwn(INTAKE_CHANNEL_NAMES, value) ? (value as InboundCvChannel) : "other";
}

export function intakeChannelName(value: string | null): string {
  const key = intakeChannelKey(value);
  return key === "other" ? "Other" : INTAKE_CHANNEL_NAMES[key];
}

/** Where a file that was held back came from: an email names its own mailbox, anything else its channel. */
export function intakeSourceName(channel: string | null, mailboxLabel: string | null): string {
  return channel === "email" && mailboxLabel ? `${mailboxLabel} inbox` : intakeChannelName(channel);
}
