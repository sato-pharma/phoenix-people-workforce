// Phoenix Support — what the AI readings cost, and the one switch that stops them (Phase 3: "a cost meter
// and one off-switch").
//
// WHAT IS METERED. Every reading this desk pays an AI for, and nothing else: the label step that says which
// fixed text fits a message, the reply drafted for the owner, a picture read, a voice note written out.
// One row each in `support_bot_ai_usage`: what it was for, which model answered, and the token counts the
// provider itself reported. 🔒 No person, no chat and no text is ever written there.
//
// WHAT THE SWITCH DOES. Off means NO AI reading of any kind is made. The bot keeps working: its buttons,
// its fixed texts, the guide pages, a person's own leave and requests, and the hand-over to the owner need
// no AI. A typed message it can no longer label gets the menu; a picture or a voice note is kept on the
// ticket and the person is asked to say it in words — exactly what already happens past a daily ceiling.
// The switch is asked inside the same gate as each ceiling, so there is no reading it does not stop.
//
// THE DOLLAR FIGURE IS AN ESTIMATE, AND IT SAYS SO. Tokens are the provider's own count; a price is
// multiplied in only for a model whose published price is written below with where it came from. A model
// with no price here is shown in tokens alone — never as zero dollars. The invoice is the only authority.

import type { AiCallUsage } from "@/lib/ai/openai-client";
import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { supportLoggable } from "@/lib/support-bot/loggable";

export const SUPPORT_AI_SWITCH_SETTING = "ai_switch";
export const SUPPORT_AI_PURPOSES = ["understanding", "draft", "picture", "voice", "assistant"] as const;
export type SupportAiPurpose = (typeof SUPPORT_AI_PURPOSES)[number];

/** What each kind of reading is, in the owner's words. */
export const SUPPORT_AI_PURPOSE_LABELS: Record<SupportAiPurpose, string> = {
  assistant: "Step-by-step replies written for employees",
  draft: "Replies drafted for you",
  picture: "Pictures and screenshots read",
  understanding: "Messages understood",
  voice: "Voice notes written out",
};

const SETTINGS = "support_bot_settings";
const USAGE = "support_bot_ai_usage";
const SWITCH_CACHE_MS = 30_000;

// ── The switch ──

export type SupportAiSwitch = { off: boolean };

/** A stored switch, trusted for nothing but its shape: anything that is not exactly "off" is on. */
export function parseSupportAiSwitch(raw: unknown): SupportAiSwitch {
  return { off: Boolean(raw && typeof raw === "object" && !Array.isArray(raw) && (raw as Record<string, unknown>).off === true) };
}

let switchCache: { at: number; off: boolean } | null = null;

export function invalidateSupportAiSwitchCache(): void {
  switchCache = null;
}

/**
 * True while the owner has switched the AI off. NEVER THROWS. A switch that cannot be read keeps its last
 * known position, and with none known it reads as on: the daily ceilings still bound the spend, and a bot
 * that stopped understanding people because one read failed would be the worse fault.
 * `fresh` skips the half-minute copy (the owner's own screen, and the moment after he presses it).
 */
export async function supportAiIsOff(options: { fresh?: boolean } = {}): Promise<boolean> {
  if (!options.fresh && switchCache && Date.now() - switchCache.at < SWITCH_CACHE_MS) return switchCache.off;
  try {
    const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("value").eq("setting_key", SUPPORT_AI_SWITCH_SETTING).limit(1);
    if (error) throw error;
    const off = parseSupportAiSwitch(((data ?? []) as Array<Record<string, unknown>>)[0]?.value).off;
    switchCache = { at: Date.now(), off };
    return off;
  } catch (error) {
    logError("The Phoenix Support AI switch could not be read; its last known position is used.", { error: supportLoggable(error), labels: { event: "support_bot_ai_switch_load_failed" } });
    return switchCache?.off ?? false;
  }
}

/** The owner's screen reads the switch itself and is told when it cannot. */
export async function readSupportAiSwitch(): Promise<SupportAiSwitch> {
  const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("value").eq("setting_key", SUPPORT_AI_SWITCH_SETTING).limit(1);
  if (error) throw error;
  return parseSupportAiSwitch(((data ?? []) as Array<Record<string, unknown>>)[0]?.value);
}

export async function saveSupportAiSwitch(input: { actorHrId: string | null; off: boolean }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert({ setting_key: SUPPORT_AI_SWITCH_SETTING, updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(input.actorHrId), value: { off: input.off } }, { onConflict: "setting_key" });
  if (error) throw error;
  invalidateSupportAiSwitchCache();
}

// ── Writing one reading down ──

const tokens = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);

/**
 * One reading the desk paid for. NEVER THROWS and never delays an answer for long: a row that cannot be
 * written is logged and the person is still answered. `usage` is what the AI door handed back; a voice note
 * is written out by a speech engine that reports no tokens, so it is counted as a reading with none.
 */
export async function recordSupportAiUse(input: { model?: string | null; purpose: SupportAiPurpose; usage?: AiCallUsage | null }): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin()
      .from(USAGE)
      .insert({
        input_tokens: tokens(input.usage?.inputTokens),
        model: input.model?.trim().slice(0, 80) || null,
        output_tokens: tokens(input.usage?.outputTokens),
        provider: input.usage?.provider ?? null,
        purpose: input.purpose,
      });
    if (error) throw error;
  } catch (error) {
    logError("Phoenix Support could not write down an AI reading; the cost meter will read low by one.", { error: supportLoggable(error), labels: { event: "support_bot_ai_usage_record_failed" } });
  }
}

// ── Prices ──

export type SupportAiPrice = { inputPerMillionUsd: number; modelPrefix: string; outputPerMillionUsd: number; source: string };

/**
 * US dollars per million tokens, ONLY for models whose published price is known, each with its source.
 * Matched by the start of the model's name, so a dated variant of the same model is priced the same.
 * 🔴 Never add a guessed price: a model that is not here is shown in tokens alone.
 *   - claude-haiku-5-5: Anthropic's published first-party rate for prompts up to 100,000 tokens (this desk's
 *     prompts are a few thousand). Read on 6 Dec 2026; re-read it before trusting it after a price change.
 *   - claude-sonnet-5-5: the same published page, one rate at every prompt size. Read on 8 Dec 2026, the day
 *     the owner moved the label step to it (understanding.ts): 20 times the small model, a token for a token.
 *   - gpt-6-luna: OpenAI's published rate, read on 15 Dec 2026, the day it became Phoenix's fast OpenAI model.
 *   - gpt-5.4-nano: the fast OpenAI model before it, kept for the readings already stored under its name.
 */
export const SUPPORT_AI_PRICES: readonly SupportAiPrice[] = [
  { inputPerMillionUsd: 0.1, modelPrefix: "claude-haiku-5-5", outputPerMillionUsd: 0.5, source: "Anthropic published rate, read 6 Dec 2026" },
  { inputPerMillionUsd: 2, modelPrefix: "claude-sonnet-5-5", outputPerMillionUsd: 10, source: "Anthropic published rate, read 8 Dec 2026" },
  { inputPerMillionUsd: 0.1, modelPrefix: "gpt-6-luna", outputPerMillionUsd: 0.5, source: "OpenAI published rate, read 15 Dec 2026" },
  { inputPerMillionUsd: 0.2, modelPrefix: "gpt-5.4-nano", outputPerMillionUsd: 1.25, source: "OpenAI rate, kept for readings stored before 15 Dec 2026" },
];

export function supportAiPriceOf(model: string | null | undefined): SupportAiPrice | null {
  const name = String(model ?? "").trim().toLowerCase();
  if (!name) return null;
  return SUPPORT_AI_PRICES.find((price) => name === price.modelPrefix || name.startsWith(`${price.modelPrefix}-`)) ?? null;
}

// ── The meter ──

export type SupportAiUsageRow = { calls: number; inputTokens: number; model: string | null; outputTokens: number; provider: string | null; purpose: SupportAiPurpose };

export type SupportAiMeter = {
  byPurpose: Array<{ calls: number; label: string; purpose: SupportAiPurpose }>;
  calls: number;
  /** Dollars for the readings whose model has a price on file. Null when none of them has. */
  estimatedUsd: number | null;
  inputTokens: number;
  outputTokens: number;
  /** Readings left out of the dollar figure: their model has no price on file, or reported no tokens. */
  unpricedCalls: number;
};

/** Adds a window's rows up. Pure. A reading with no price is counted, and kept out of the dollars. */
export function supportAiMeter(rows: readonly SupportAiUsageRow[]): SupportAiMeter {
  let usd = 0;
  let priced = 0;
  let unpricedCalls = 0;
  let calls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const purposes = new Map<SupportAiPurpose, number>();
  for (const row of rows) {
    calls += row.calls;
    inputTokens += row.inputTokens;
    outputTokens += row.outputTokens;
    purposes.set(row.purpose, (purposes.get(row.purpose) ?? 0) + row.calls);
    const price = supportAiPriceOf(row.model);
    if (price && row.inputTokens + row.outputTokens > 0) {
      usd += (row.inputTokens * price.inputPerMillionUsd + row.outputTokens * price.outputPerMillionUsd) / 1_000_000;
      priced += row.calls;
    } else {
      unpricedCalls += row.calls;
    }
  }
  return {
    byPurpose: SUPPORT_AI_PURPOSES.filter((purpose) => (purposes.get(purpose) ?? 0) > 0).map((purpose) => ({ calls: purposes.get(purpose) ?? 0, label: SUPPORT_AI_PURPOSE_LABELS[purpose], purpose })),
    calls,
    estimatedUsd: priced > 0 ? Math.round(usd * 10_000) / 10_000 : null,
    inputTokens,
    outputTokens,
    unpricedCalls,
  };
}

/**
 * "$0.42" — and under a cent, "less than $0.01", never a row of zeros that reads as free. A figure exists
 * only when a priced reading was made, so one that rounds to nothing is still under a cent, not zero.
 */
export function supportUsdText(usd: number | null): string | null {
  if (usd === null) return null;
  if (usd < 0.01) return "less than $0.01";
  return `$${usd.toFixed(2)}`;
}

const count = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
};

/** The readings between two moments, added up by the database (`phx_support_bot_ai_usage_summary`). Throws when unreadable. */
export async function loadSupportAiUsage(from: Date, to: Date): Promise<SupportAiUsageRow[]> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_support_bot_ai_usage_summary", { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).flatMap((row) => {
    const purpose = SUPPORT_AI_PURPOSES.find((candidate) => candidate === row.purpose);
    if (!purpose) return [];
    return [
      {
        calls: count(row.calls),
        inputTokens: count(row.input_tokens),
        model: typeof row.model === "string" && row.model.trim() ? row.model.trim() : null,
        outputTokens: count(row.output_tokens),
        provider: typeof row.provider === "string" && row.provider.trim() ? row.provider.trim() : null,
        purpose,
      },
    ];
  });
}
