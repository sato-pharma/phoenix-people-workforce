import type { Metadata } from "next";

import { TelegramMiniApp } from "@/components/telegram-mini-app/telegram-mini-app";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Approvals | Phoenix",
};

/**
 * The Telegram Mini App (15 Dec 2026): the page the Phoenix bot's "Approvals" menu button opens. Public
 * by address, like /privacy, because Telegram opens it without a Phoenix session; everything it shows is
 * answered by /api/telegram/mini-app/*, which checks Telegram's signature on every call.
 */
export default function TelegramAppPage() {
  return <TelegramMiniApp />;
}
