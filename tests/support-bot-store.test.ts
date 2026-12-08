import assert from "node:assert/strict";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { supportHelpButtonFor } from "../src/lib/support-bot/audience.ts";
import { initialCoachState } from "../src/lib/support-bot/coach.ts";
import {
  claimSupportUpdate,
  consumeSupportHelpLink,
  createSupportConversation,
  findNotificationHrIds,
  hashSupportHelpToken,
  invalidateSupportHelpAudienceCache,
  invalidateSupportWordingCache,
  loadSupportHelpAudience,
  loadSupportPerson,
  loadSupportWordingOverrides,
  mintSupportHelpLink,
  saveSupportHelpAudience,
  supportConversationContext,
  supportFirstName,
  updateSupportConversation,
  type SupportConversation,
} from "../src/lib/support-bot/store.ts";
import { supportWordingOverrideKey } from "../src/lib/support-bot/wording.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, writtenRow, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the rules its database writes rest on, run against the in-memory PostgREST
// (tests/support/postgrest-stand-in.ts): the real admin client, every request recorded, no network.
//
//   1. A Telegram update is taken in ONCE: a re-delivery is not answered twice, and a claim that
//      failed for any other reason is an error, never "claimed".
//   2. A link from Phoenix works once, for fifteen minutes, and only its hash is ever stored.
//   3. The Get help dial reads OFF whenever it cannot be read, and a failed read is not remembered.
//   4. Who is shown the button is decided on the server from the dial and the organogram.
//   5. A person is served only with an active login that is their own and an employment that has
//      not ended; the notification bot's table is read and never written.
//   6. Two messages arriving together share one ticket.
//   7. A ticket is saved onto what it holds NOW: a save from an older copy never puts a note back, and two
//      messages are two unread.
// ─────────────────────────────────────────────────────────────────────────────

const DUPLICATE: Failure = { body: { code: "23505", details: null, hint: null, message: "duplicate key value violates unique constraint" }, status: 409 };
const BROKEN: Failure = { body: { code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" }, status: 500 };
const SUPPORT_KEY = "test-only-support-bot-key";
const RESETS = { resets: [invalidateSupportHelpAudienceCache, invalidateSupportWordingCache] };

async function testAnUpdateIsTakenInOnce() {
  const claimed = new Set<number>();
  let broken = false;
  const standIn: StandIn = {
    failWrites: {
      // The table's primary key: a second insert of the same update number is a unique violation.
      support_bot_updates: (seen) => {
        if (broken) return BROKEN;
        const id = Number(writtenRow(seen).update_id);
        if (claimed.has(id)) return DUPLICATE;
        claimed.add(id);
        return null;
      },
    },
    tables: { support_bot_updates: [] },
  };
  await withPostgrestStandIn(standIn, async (seen) => {
    assert.equal(await claimSupportUpdate(900), true);
    assert.equal(await claimSupportUpdate(900), false, "🔴 HEADLINE 1: an update Telegram delivers twice is taken in once");
    assert.equal(await claimSupportUpdate(901), true);
    broken = true;
    await assert.rejects(() => claimSupportUpdate(902), "🔴 HEADLINE 1: a claim that failed is an error — never read as claimed, never as a duplicate");
    assert.equal(outboundCalls(seen).length, 0);
  });
  assert.deepEqual(standIn.tables.support_bot_updates?.map((row) => row.update_id), [900, 901]);
}

async function testALinkWorksOnceAndOnlyItsHashIsStored() {
  const standIn: StandIn = { tables: { support_bot_help_links: [] } };
  await withPostgrestStandIn(standIn, async (seen) => {
    const context = { customerId: null, customerName: "Dr Hany Fawzy", listType: "PM" as const, reason: "no_signboard" as const, step: null, topic: "validation" as const };
    const before = Date.now();
    const token = await mintSupportHelpLink({ context, hrId: "e-1", loginId: "mona" });
    assert.match(token, /^[A-Za-z0-9_-]{32}$/, "the token is the alphabet Telegram's start parameter allows");

    const stored = writtenRow(writesTo(seen, "support_bot_help_links")[0]!);
    assert.equal(stored.token_hash, hashSupportHelpToken(token));
    assert.ok(!JSON.stringify(stored).includes(token), "🔴 HEADLINE 2: the link itself is never stored — only its hash");
    assert.equal(stored.hr_id, "E-1", "the person is written in the stored form of their HR id");
    const lifetime = Date.parse(String(stored.expires_at)) - before;
    assert.ok(lifetime > 14 * 60_000 && lifetime <= 15 * 60_000 + 5_000, `it lasts fifteen minutes (${Math.round(lifetime / 1000)} s)`);

    // A token that is not the shape this desk mints is refused without asking the database.
    const asked = seen.length;
    for (const junk of ["", "short", "has spaces in it and is long enough to pass", `${"a".repeat(30)}/..`, "a".repeat(65)]) {
      assert.equal(await consumeSupportHelpLink(junk, "501"), null);
    }
    assert.equal(seen.length, asked, "a malformed token reaches nothing");
    assert.equal(await consumeSupportHelpLink("b".repeat(32), "501"), null, "an unknown link is nobody");

    assert.deepEqual(await consumeSupportHelpLink(token, "501"), { context, hrId: "E-1", loginId: "mona" });
    const used = standIn.tables.support_bot_help_links![0]!;
    assert.equal(used.used_by_chat_id, "501");
    assert.ok(used.used_at, "the link is marked used in the same statement that reads it");

    assert.equal(await consumeSupportHelpLink(token, "777"), null, "🔴 HEADLINE 2: a link works once — a second Telegram opening it gets nobody");
    assert.equal(standIn.tables.support_bot_help_links![0]!.used_by_chat_id, "501", "and the first use is not overwritten");

    // Past its fifteen minutes: refused, and left untouched.
    const late = "c".repeat(32);
    standIn.tables.support_bot_help_links!.push({ context: {}, expires_at: new Date(Date.now() - 60_000).toISOString(), hr_id: "E-2", login_id: null, token_hash: hashSupportHelpToken(late), used_at: null });
    assert.equal(await consumeSupportHelpLink(late, "501"), null, "🔴 HEADLINE 2: an expired link connects nobody");
    assert.equal(standIn.tables.support_bot_help_links![1]!.used_at, null);
    assert.equal(outboundCalls(seen).length, 0);
  });
}

async function testTheDialReadsOffWhenItCannotBeRead() {
  let failing = false;
  const standIn: StandIn = {
    failReads: { support_bot_settings: () => (failing ? BROKEN : null) },
    tables: {},
  };
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      invalidateSupportHelpAudienceCache();
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "off" }, "🔴 HEADLINE 3: nobody saved the dial yet — the button is shown to nobody");

      await saveSupportHelpAudience({ actorHrId: "B-10", audience: { mode: "team", teamSeatId: "DM1" } });
      const write = writesTo(seen, "support_bot_settings")[0]!;
      assert.equal(write.params.get("on_conflict"), "setting_key");
      assert.deepEqual(
        { key: writtenRow(write).setting_key, updatedBy: writtenRow(write).updated_by_hr_id, value: writtenRow(write).value },
        { key: "help_audience", updatedBy: "B-10", value: { mode: "team", teamSeatId: "DM1" } },
      );
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "team", teamSeatId: "DM1" }, "a save is read back at once, not a minute later");

      const asked = seen.length;
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "team", teamSeatId: "DM1" });
      assert.equal(seen.length, asked, "the dial is kept a minute in this process: every open of the rep's page asks it");

      await saveSupportHelpAudience({ actorHrId: "B-10", audience: { mode: "everyone" } });
      assert.equal(standIn.tables.support_bot_settings?.length, 1, "turning the dial rewrites its one row");
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "everyone" });

      // The table cannot be read: OFF — and the failure is not remembered.
      invalidateSupportHelpAudienceCache();
      failing = true;
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "off" }, "🔴 HEADLINE 3: a dial that cannot be read shows the button to nobody");
      failing = false;
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "everyone" }, "🔴 HEADLINE 3: a failed read is not held for a minute — the next open asks again");

      // A value nobody could have saved from the screen.
      invalidateSupportHelpAudienceCache();
      standIn.tables.support_bot_settings![0]!.value = { mode: "team" };
      assert.deepEqual(await loadSupportHelpAudience(), { mode: "off" }, "a team with no seat is nobody, never everybody");
      assert.equal(outboundCalls(seen).length, 0);
    },
    RESETS,
  );
}

function orgRow(values: { hr: string | null; parent: string | null; path: string[]; seat: string; tier: string }): Row {
  return { area_code: null, area_name: null, is_other_pseudo_dm: false, line_code: null, line_name: null, occupant_hr_id: values.hr, parent_seat_id: values.parent, path: values.path, region_code: null, region_name: null, seat_id: values.seat, seat_label: null, seat_tier: values.tier };
}

async function testWhoIsShownTheButton() {
  const rep = createAccessContext({ hrId: "E-1", loginId: "mona", role: "Medical Rep", source: "session" });
  const otherRep = createAccessContext({ hrId: "E-2", loginId: "karim", role: "Medical Rep", source: "session" });
  const testAccount = createAccessContext({ hrId: "E-1", loginId: "TEST-REP", role: "Medical Rep", source: "session", testPersona: { loginId: "TEST-REP", mirrorsHrId: "E-1" } });
  const devHeader = createAccessContext({ hrId: "E-1", role: "Medical Rep", source: "dev-header" });
  const env = process.env as Record<string, string | undefined>;
  const savedKey = env.TELEGRAM_SUPPORT_BOT_TOKEN;

  const standIn: StandIn = {
    tables: {
      au_v_org_tree: [
        orgRow({ hr: "D-1", parent: null, path: ["DM1"], seat: "DM1", tier: "DM" }),
        orgRow({ hr: "D-2", parent: null, path: ["DM2"], seat: "DM2", tier: "DM" }),
        orgRow({ hr: "E-1", parent: "DM1", path: ["DM1", "REP1"], seat: "REP1", tier: "REP" }),
        orgRow({ hr: "E-2", parent: "DM2", path: ["DM2", "REP2"], seat: "REP2", tier: "REP" }),
      ],
      support_bot_settings: [{ setting_key: "help_audience", value: { mode: "everyone" } }],
    },
  };
  const setDial = (value: unknown) => {
    standIn.tables.support_bot_settings![0]!.value = value;
    invalidateSupportHelpAudienceCache();
  };

  try {
    await withPostgrestStandIn(
      standIn,
      async (seen) => {
        // No key for the bot: nothing is read and nobody is shown a button that would open nothing.
        delete env.TELEGRAM_SUPPORT_BOT_TOKEN;
        invalidateSupportHelpAudienceCache();
        assert.equal(await supportHelpButtonFor(rep), false);
        assert.equal(seen.length, 0, "with no bot key the dial is not even read");

        env.TELEGRAM_SUPPORT_BOT_TOKEN = SUPPORT_KEY;
        assert.equal(await supportHelpButtonFor(testAccount), false, "🔴 HEADLINE 4: a test account is never shown the button — its link would name the real employee");
        assert.equal(await supportHelpButtonFor(devHeader), false);
        assert.equal(seen.length, 0, "a session that could not use the link costs no read");

        assert.equal(await supportHelpButtonFor(rep), true, "every rep, once the owner says every rep");
        assert.equal(await supportHelpButtonFor(otherRep), true);

        setDial({ mode: "team", teamSeatId: "DM1" });
        assert.equal(await supportHelpButtonFor(rep), true, "the trial team's rep is shown the button");
        assert.equal(await supportHelpButtonFor(otherRep), false, "🔴 HEADLINE 4: a rep of another team is not");
        assert.equal(await supportHelpButtonFor(createAccessContext({ hrId: "D-1", loginId: "dm1", role: "District Manager", source: "session" })), true, "the team's district manager sees what the reps see");

        setDial({ mode: "off" });
        assert.equal(await supportHelpButtonFor(rep), false, "🔴 HEADLINE 4: OFF hides it from everyone");

        setDial({ mode: "team", teamSeatId: "A-TEAM-THAT-LEFT" });
        assert.equal(await supportHelpButtonFor(rep), false, "a team that is no longer in the organogram is nobody");

        assert.equal(writesTo(seen, "support_bot_settings").length + writesTo(seen, "au_v_org_tree").length, 0, "deciding who sees a button writes nothing");
        assert.equal(outboundCalls(seen).length, 0);
      },
      RESETS,
    );

    // The organogram cannot be read: the button is not shown, and the page is not failed by it.
    const blind: StandIn = { failReads: { au_v_org_tree: BROKEN }, tables: { support_bot_settings: [{ setting_key: "help_audience", value: { mode: "team", teamSeatId: "DM1" } }] } };
    await withPostgrestStandIn(
      blind,
      async () => {
        env.TELEGRAM_SUPPORT_BOT_TOKEN = SUPPORT_KEY;
        invalidateSupportHelpAudienceCache();
        assert.equal(await supportHelpButtonFor(rep), false, "🔴 HEADLINE 4: a read that fails never shows the button, and never throws into the rep's page");
      },
      RESETS,
    );
  } finally {
    if (savedKey === undefined) delete env.TELEGRAM_SUPPORT_BOT_TOKEN;
    else env.TELEGRAM_SUPPORT_BOT_TOKEN = savedKey;
    invalidateSupportHelpAudienceCache();
  }
}

async function testWhoIsServed() {
  const standIn: StandIn = {
    tables: {
      app_auth_users: [
        { hr_id: "E-1", is_active: true, is_test_persona: false, name: "Mona Adel" },
        { hr_id: "E-2", is_active: false, is_test_persona: false, name: "Karim Samir" },
        { hr_id: "E-3", is_active: true, is_test_persona: true, name: "Test Rep" },
        { hr_id: "E-4", is_active: true, is_test_persona: false, name: "Laila Nabil" },
        { hr_id: "E-5", is_active: true, is_test_persona: false, name: "Office Login" },
      ],
      employees: [
        { employment_status: "active", full_name: "Dr. Mona Adel Hassan", hr_id: "E-1" },
        { employment_status: "active", full_name: "Karim Samir", hr_id: "E-2" },
        { employment_status: "active", full_name: "Somebody Real", hr_id: "E-3" },
        { employment_status: "resigned", full_name: "Laila Nabil", hr_id: "E-4" },
      ],
      telegram_connections: [
        { hr_id: "E-1", status: "connected", telegram_chat_id: "501" },
        { hr_id: "e-1", status: "connected", telegram_chat_id: "501" },
        { hr_id: "E-2", status: "disconnected", telegram_chat_id: "501" },
        { hr_id: "E-9", status: "connected", telegram_chat_id: "999" },
        { hr_id: "E-6", status: "connected", telegram_chat_id: "600" },
        { hr_id: "E-7", status: "connected", telegram_chat_id: "600" },
      ],
    },
  };
  await withPostgrestStandIn(standIn, async (seen) => {
    assert.deepEqual(await loadSupportPerson("e-1"), { firstName: "Mona", fullName: "Dr. Mona Adel Hassan", hrId: "E-1" }, "greeted by first name, the title skipped");
    assert.equal(await loadSupportPerson("E-2"), null, "🔴 HEADLINE 5: a login that is switched off is not served");
    assert.equal(await loadSupportPerson("E-3"), null, "🔴 HEADLINE 5: a test account is not a person");
    assert.equal(await loadSupportPerson("E-4"), null, "🔴 HEADLINE 5: somebody who left is not served, whatever Telegram they still hold");
    assert.deepEqual(await loadSupportPerson("E-5"), { firstName: "Office", fullName: "Office Login", hrId: "E-5" }, "a login with no employee row is served by its own name");
    assert.equal(await loadSupportPerson("E-404"), null);
    assert.equal(await loadSupportPerson("  "), null);

    assert.equal((await findNotificationHrIds("501")).length, 1, "one person, however their HR id was typed on two rows; a disconnected row does not count");
    assert.equal((await findNotificationHrIds("600")).length, 2, "two people on one Telegram are two — the desk then recognises neither");
    assert.deepEqual(await findNotificationHrIds("12345"), []);
    assert.equal(writesTo(seen, "telegram_connections").length, 0, "🔴 HEADLINE 5: the notification bot's table is read here and never written");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0);
    assert.equal(outboundCalls(seen).length, 0);
  });

  assert.equal(supportFirstName("  د. منى   عادل "), "منى");
  assert.equal(supportFirstName("Eng. Karim Samir"), "Karim");
  assert.equal(supportFirstName("Dr"), "Dr", "a name that is only a title is still a name");
  assert.equal(supportFirstName(""), "");
}

async function testTicketsAndWording() {
  const openChats = () => new Set((standIn.tables.support_bot_conversations ?? []).filter((row) => row.status === "open").map((row) => String(row.chat_id)));
  const standIn: StandIn = {
    failWrites: {
      // The partial unique index: one OPEN ticket a chat.
      support_bot_conversations: (seen: Seen) => (seen.method === "POST" && openChats().has(String(writtenRow(seen).chat_id)) ? DUPLICATE : null),
    },
    tables: {
      support_bot_conversations: [],
      support_bot_wording: [
        { body_text: "Your ticket {ticket} is with Omar now.", language: "en", wording_key: "handover_done" },
        { body_text: "Omar has it.", language: "ar", wording_key: "handover_done" },
        { body_text: "Anything", language: "en", wording_key: "a_text_the_bot_no_longer_has" },
        { body_text: "Solved", language: "fr", wording_key: "btn_solved" },
      ],
    },
  };
  const draft = { chatId: "501", coach: initialCoachState(), hrId: "e-1", language: "en" as const, personName: "Mona Adel", topic: null };
  let first: SupportConversation | null = null;

  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // The stand-in fills only `id` and `created_at`; the rest are the table's own defaults.
      const defaults = { last_message_at: new Date().toISOString(), status: "open", ticket_number: 1001, unread_for_owner: 0 };
      first = await createSupportConversation(draft);
      Object.assign(standIn.tables.support_bot_conversations![0]!, defaults);
      const second = await createSupportConversation({ ...draft, language: "ar" });
      assert.equal(standIn.tables.support_bot_conversations!.length, 1, "🔴 HEADLINE 6: two messages arriving together open ONE ticket");
      assert.equal(second.id, first.id, "and the second message is given the first one's ticket");
      assert.equal(standIn.tables.support_bot_conversations![0]!.hr_id, "E-1");

      await updateSupportConversation(second, { lastSaid: "The clinic has no sign", unreadForOwner: -4 });
      const row = standIn.tables.support_bot_conversations![0]!;
      const notes = { answeredAt: null, coach: initialCoachState(), draft: null, followUpAckAt: null, handlingAt: null, handlingBy: null, lastSaid: "The clinic has no sign", ownerNoticeAt: null };
      assert.deepEqual(row.context, notes, "a ticket's notes are always written whole, so one change never drops the coach's place");
      // Phase 2: a drafted reply, "I'll handle it" and "answered" are notes of the same ticket. Writing one
      // keeps every other, and a draft that was sent is cleared rather than left to be sent twice.
      const withNotes = { ...second, lastSaid: "The clinic has no sign" };
      const taken = supportConversationContext(withNotes, { draft: "Test suggested reply", handlingAt: "2026-12-06T08:00:00.000Z", handlingBy: "Test Person Two" });
      assert.deepEqual(taken, { ...notes, draft: "Test suggested reply", handlingAt: "2026-12-06T08:00:00.000Z", handlingBy: "Test Person Two" });
      const answered = supportConversationContext({ ...withNotes, draft: "Test suggested reply", handlingBy: "Test Person Two" }, { answeredAt: "2026-12-06T08:05:00.000Z", draft: null });
      assert.deepEqual(answered, { ...notes, answeredAt: "2026-12-06T08:05:00.000Z", handlingBy: "Test Person Two" }, "🔴 a reply that was sent clears the draft and keeps who is handling the ticket");
      assert.equal(row.unread_for_owner, 0, "an unread count is never negative");
      assert.equal(row.status, "open", "a change that names no status leaves it");

      // 🔴 HEADLINE 7: two messages read the same ticket and each saves from its own copy. The second save keeps
      // the first one's notes and adds its unread message to the first one's.
      const copy: SupportConversation = { ...second, lastSaid: "The clinic has no sign" };
      await updateSupportConversation(copy, { handlingAt: "2026-12-06T08:00:00.000Z", handlingBy: "Test Person Two", unreadForOwner: copy.unreadForOwner + 1 });
      await updateSupportConversation(copy, { draft: "Test suggested reply", unreadForOwner: copy.unreadForOwner + 1 });
      assert.deepEqual(
        row.context,
        { ...notes, draft: "Test suggested reply", handlingAt: "2026-12-06T08:00:00.000Z", handlingBy: "Test Person Two" },
        "🔴 HEADLINE 7: a save from an older copy does not put back what that copy held: the handling mark is kept",
      );
      assert.equal(row.unread_for_owner, 2, "🔴 HEADLINE 7: two messages are two unread, not one");

      // And a save that lands BETWEEN this one's read and its write is not written over: this one reads again.
      const oneOpenTicket = standIn.failWrites!.support_bot_conversations!;
      let landedBetween = false;
      standIn.failWrites!.support_bot_conversations = (write: Seen) => {
        if (write.method === "PATCH" && !landedBetween) {
          landedBetween = true;
          Object.assign(row, { context: { ...(row.context as Row), ownerNoticeAt: "2026-12-06T09:00:00.000Z" }, unread_for_owner: 3, updated_at: "2026-12-06T09:00:00.000Z" });
        }
        return null;
      };
      await updateSupportConversation(copy, { followUpAckAt: "2026-12-06T09:00:05.000Z", unreadForOwner: copy.unreadForOwner + 1 });
      standIn.failWrites!.support_bot_conversations = oneOpenTicket;
      assert.equal(landedBetween, true);
      assert.deepEqual(
        row.context,
        { ...notes, draft: "Test suggested reply", followUpAckAt: "2026-12-06T09:00:05.000Z", handlingAt: "2026-12-06T08:00:00.000Z", handlingBy: "Test Person Two", ownerNoticeAt: "2026-12-06T09:00:00.000Z" },
        "🔴 HEADLINE 7: the save that landed in between keeps its note, and this one adds its own",
      );
      assert.equal(row.unread_for_owner, 4, "and its unread message is added to the three already there");
      await updateSupportConversation(copy, { unreadForOwner: 0 });
      assert.equal(row.unread_for_owner, 0, "zero is the owner having read it: it stays zero");

      // The owner's edits: only the ones that still pass their checks are used.
      invalidateSupportWordingCache();
      const overrides = await loadSupportWordingOverrides();
      assert.deepEqual([...overrides.keys()], [supportWordingOverrideKey("handover_done", "en")], "🔴 an edit that dropped {ticket}, a text the bot no longer has and a language it does not speak are all skipped");
      assert.equal(outboundCalls(seen).length, 0);
    },
    RESETS,
  );

  // A wording table that cannot be read means the bot speaks its defaults — never that it goes silent.
  await withPostgrestStandIn(
    { failReads: { support_bot_wording: BROKEN }, tables: {} },
    async () => {
      invalidateSupportWordingCache();
      assert.equal((await loadSupportWordingOverrides()).size, 0, "🔴 an unreadable wording table never stops the bot answering");
    },
    RESETS,
  );

  assert.ok(first, "the ticket was opened");
  const current = first as SupportConversation;
  assert.deepEqual(
    supportConversationContext({ ...current, followUpAckAt: "2026-12-05T10:00:00.000Z", lastSaid: "before", ownerNoticeAt: "2026-12-05T09:00:00.000Z" }, { followUpAckAt: null }),
    { answeredAt: null, coach: current.coach, draft: null, followUpAckAt: null, handlingAt: null, handlingBy: null, lastSaid: "before", ownerNoticeAt: "2026-12-05T09:00:00.000Z" },
    "null clears a note, leaving a note out keeps it",
  );
}

export async function runSupportBotStoreTests(): Promise<void> {
  await testAnUpdateIsTakenInOnce();
  await testALinkWorksOnceAndOnlyItsHashIsStored();
  await testTheDialReadsOffWhenItCannotBeRead();
  await testWhoIsShownTheButton();
  await testWhoIsServed();
  await testTicketsAndWording();
}
