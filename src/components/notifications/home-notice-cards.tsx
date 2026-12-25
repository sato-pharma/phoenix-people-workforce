import { HomeNoticesShown } from "@/components/notifications/home-notices-shown";
import { homeNoticesInTime, readHomeNotices } from "@/lib/notifications/home-notices";

/**
 * A home page's two notices, the push card and then the Telegram card, drawn by the server with the page
 * (src/lib/notifications/home-notices.ts). Never under a Suspense of their own: that would send them after the
 * page and push it down again. A screen that runs in the browser takes them from its page, as a slot.
 */
export async function HomeNoticeCards() {
  const { push, telegram } = await homeNoticesInTime(readHomeNotices());
  return <HomeNoticesShown push={push} telegram={telegram} />;
}
