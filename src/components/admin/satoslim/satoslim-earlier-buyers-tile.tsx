"use client";

import { Loader2, Send } from "lucide-react";

import { askConfirm } from "@/components/ui/ask";
import { CheckTile } from "@/components/ui/form-kit";
import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { earlierOffer, earlierOfferWords, SATOSLIM_EARLIER_TEMPLATE } from "@/lib/satoslim-orders/whatsapp/earlier-shape";
import { SATOSLIM_REORDER_COST_USD, SATOSLIM_REORDER_TEMPLATE } from "@/lib/satoslim-orders/whatsapp/reorder-shape";

import { standingWords, SUBMITTABLE, type MetaStanding } from "./satoslim-whatsapp-template-words";

/** One of the two paid messages as the buyer reads it, with the two buttons both carry. */
export function PaidMessageWords({ body, title }: { body: string; title: string }) {
  return (
    <div className="border border-slate-200 p-4">
      <p className="text-sm font-bold text-slate-900">{title}</p>
      <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-700" dir="rtl">
        {body}
      </p>
      <p className="mt-2 break-words text-sm text-slate-600">
        Two buttons under it: <bdi>{SATOSLIM_REORDER_TEMPLATE.buttons.again}</bdi> and <bdi>{SATOSLIM_REORDER_TEMPLATE.buttons.stop}</bdi>. {"{{1}}"} is the buyer&rsquo;s first name.
      </p>
    </div>
  );
}

/** Sends one message's wording to Meta; shown only while Meta holds none by its name. */
export function SubmitToMetaButton({ busy, label, onPress, standing, submitting }: { busy: boolean; label: string; onPress: () => void; standing: MetaStanding | null; submitting: boolean }) {
  if (!standing || !SUBMITTABLE.has(standing.status)) return null;
  return (
    <button className={phxButtonGhostClassName} disabled={busy} onClick={onPress} type="button">
      {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
      {label}
    </button>
  );
}

function waitingWords(waiting: number | null, cap: number, error: string | null): string {
  if (error) return `The earlier buyers could not be counted: ${error}`;
  if (waiting === null) return "Counting the earlier buyers.";
  return `${waiting.toLocaleString("en-US")} may be written to now. A full day is ${cap} messages of both kinds, $${(cap * SATOSLIM_REORDER_COST_USD).toFixed(2)}.`;
}

/** The message to earlier buyers (owner, 1 Jan 2027): its switch, who it reaches and what it says. Off until he turns it on. */
export function EarlierBuyersTile(props: {
  cap: number;
  countError: string | null;
  metaError: string | null;
  on: boolean;
  onToggle: (next: boolean) => void;
  saving: boolean;
  standing: MetaStanding | null;
  waiting: number | null;
}) {
  async function toggle(next: boolean) {
    const question =
      "Turn the message to earlier buyers ON? Most of them never wrote to us on WhatsApp, and the store told them only that we would write about their order. If some report it, Meta may limit the number that confirms the orders. The message stops by itself when Meta no longer calls the number healthy.";
    if (next && !(await askConfirm(question, { confirmLabel: "Turn on", title: "The message to earlier buyers" }))) return;
    props.onToggle(next);
  }

  return (
    <>
      <CheckTile checked={props.on} onChange={(next) => void toggle(next)}>
        <span className="min-w-0 text-sm">
          <span className="block font-bold text-slate-900">{props.on ? "Earlier buyers ON — one message to a buyer of months ago" : "Earlier buyers OFF — nobody of months ago is written to"}</span>
          <span className="block text-slate-600">
            One paid message, a month for each box after the last order and never past eight months. Whoever bought more than once goes first, then the latest order. Never to a buyer who cancelled, returned, named an illness or asked for no more messages. It uses what the reorder reminder leaves of the same daily limit.
          </span>
          <span className="mt-1 block break-words text-slate-700">{waitingWords(props.waiting, props.cap, props.countError)}</span>
          <span className="mt-1 block break-words text-slate-700">{`Its message with Meta: ${standingWords(props.standing, props.metaError)}`}</span>
        </span>
        {props.saving ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
      </CheckTile>
      <PaidMessageWords body={SATOSLIM_EARLIER_TEMPLATE.body.replace("{{2}}", earlierOfferWords(earlierOffer(2)!))} title="What an earlier buyer of two boxes reads" />
    </>
  );
}
