"use client";

import { useState } from "react";

import { PushOptInNudge } from "@/components/notifications/push-opt-in-nudge";
import { TelegramHomeCard } from "@/components/notifications/telegram-home-card";

/**
 * What the page opened with is what stays until the person answers or leaves: some home pages refresh
 * themselves while they are open, and a card that came or went on a refresh would move the page under him.
 */
export function HomeNoticesShown({ push, telegram }: { push: boolean; telegram: boolean }) {
  const [opened] = useState({ push, telegram });
  return (
    <>
      {opened.push ? <PushOptInNudge /> : null}
      {opened.telegram ? <TelegramHomeCard /> : null}
    </>
  );
}
