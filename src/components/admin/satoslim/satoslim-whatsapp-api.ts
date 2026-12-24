// The Satoslim WhatsApp page's one fetch helper: JSON in, JSON out, the server's own sentence on failure.
import { replyMessage } from "@/lib/http/reply-words";

export async function satoslimWhatsAppCall<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`/api/admin/satoslim/whatsapp/${path}`, {
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"),
  });
  const json = (await response.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!response.ok) throw new Error(replyMessage(json, `The server answered ${response.status}.`));
  return json;
}
