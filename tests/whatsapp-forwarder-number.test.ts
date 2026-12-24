import assert from "node:assert/strict";

import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

import { isForwarderByRecords, recordCarriesNumber } from "@/lib/recruitment/inbound/whatsapp-forwarder-rules.ts";
import { isForwarderNumber } from "@/lib/recruitment/inbound/whatsapp-rejection-message.ts";

/**
 * A number is a FORWARDER's only when its CVs became a DIFFERENT person — never because one applicant
 * sent two files and got two records before anyone merged them.
 *
 * THE BUG THIS PINS. Production, 19 Dec 2026: "Ask again on WhatsApp" refused Kamal Shaker (an Arabic
 * and an English CV) and Andrew Magdy (a CV and a cover letter) with "The only number on file sent
 * CVs for several people", because the check called a number a forwarder's the moment its CVs had
 * become ANY other record. 15 more numbers on production had that shape. On every one of them all the
 * records carry the sender's own number; on the two real forwarders' numbers none does. The numbers
 * below are made up; the shapes are those.
 */
export async function runWhatsAppForwarderNumberTests() {
  const sender = "201000000001";

  // ── The rule ─────────────────────────────────────────────────────────────────────────────────
  const own = { phone: "+201000000001", whatsapp: null };
  assert.equal(recordCarriesNumber(own, sender), true);
  assert.equal(recordCarriesNumber({ phone: "01000000001", whatsapp: null }, sender), true, "the local way of writing the same mobile is the same number");
  assert.equal(recordCarriesNumber({ phone: null, whatsapp: "+20 100 000 0001" }, sender), true, "their WhatsApp number counts as theirs");
  assert.equal(recordCarriesNumber({ phone: null, whatsapp: null }, sender), false);

  assert.equal(isForwarderByRecords({ candidate: own, others: [], waId: sender }), false, "nobody else: not a forwarder");
  assert.equal(
    isForwarderByRecords({ candidate: own, others: [{ phone: "+201000000001", whatsapp: null }], waId: sender }),
    false,
    "one applicant's own two records (two files, not merged yet) are not somebody else",
  );
  assert.equal(
    isForwarderByRecords({ candidate: own, others: [{ phone: "01000000001", whatsapp: null }, { phone: "+201000000001", whatsapp: null }], waId: sender }),
    false,
    "three files from one person are still one person",
  );
  assert.equal(
    isForwarderByRecords({ candidate: { phone: "+201000000002", whatsapp: null }, others: [{ phone: "+201000000003", whatsapp: null }], waId: sender }),
    true,
    "the forwarder's shape: every record its own phone, none the sender's",
  );
  assert.equal(
    isForwarderByRecords({ candidate: own, others: [{ phone: "+201000000001", whatsapp: null }, { phone: "+201000000004", whatsapp: null }], waId: sender }),
    true,
    "one stranger among the records makes it a forwarder's number",
  );
  assert.equal(
    isForwarderByRecords({ candidate: { phone: "+201000000005", whatsapp: null }, others: [own], waId: sender }),
    true,
    "a friend's CV sent from the sender's phone: the friend is not the number's owner, so they are kept out",
  );
  assert.equal(
    isForwarderByRecords({ candidate: own, others: [{ phone: null, whatsapp: null }], waId: sender }),
    true,
    "a record with no phone cannot be shown to be the same person, so it stays somebody else",
  );

  // ── The read, against the database stand-in ──────────────────────────────────────────────────
  const tables = (candidates: Array<{ id: string; phone: string | null }>, events: Array<{ candidate_id: string; sender: string }>): StandIn => ({
    tables: {
      ats_candidates: candidates.map((row) => ({ ...row, whatsapp: null })),
      ats_cv_intake_events: events.map((row, index) => ({ candidate_id: row.candidate_id, id: `event-${index}`, sender_identifier: row.sender })),
    },
  });
  const a = "00000000-0000-4000-8000-00000000000a";
  const b = "00000000-0000-4000-8000-00000000000b";
  const c = "00000000-0000-4000-8000-00000000000c";

  let answer: boolean | null = null;
  await withPostgrestStandIn(
    tables(
      [{ id: a, phone: "+201000000001" }, { id: b, phone: "+201000000001" }],
      [{ candidate_id: a, sender: "+201000000001" }, { candidate_id: b, sender: "+201000000001" }],
    ),
    async () => {
      answer = await isForwarderNumber(sender, a);
    },
  );
  assert.equal(answer, false, "isForwarderNumber: one person's two records on their own number are not a forwarder's");

  answer = null;
  await withPostgrestStandIn(
    tables(
      [{ id: a, phone: "+201000000002" }, { id: c, phone: "+201000000003" }],
      [{ candidate_id: a, sender: "+201000000001" }, { candidate_id: c, sender: "+201000000001" }],
    ),
    async () => {
      answer = await isForwarderNumber(sender, a);
    },
  );
  assert.equal(answer, true, "isForwarderNumber: two different people from one number is still a forwarder's");

  answer = null;
  await withPostgrestStandIn(tables([{ id: a, phone: "+201000000001" }], [{ candidate_id: a, sender: "+201000000001" }]), async () => {
    answer = await isForwarderNumber(sender, a);
  });
  assert.equal(answer, false, "isForwarderNumber: a number whose CVs became only this candidate");
}
