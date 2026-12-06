/**
 * A quiet-hours window that holds the present moment in Cairo, two hours either side, so it never
 * lapses mid-run. Quiet hours are judged against the Cairo clock (isWithinQuietHours, system.ts), so a
 * test that wants a person "inside their quiet hours right now" builds the window around now instead
 * of freezing the clock.
 */
export function quietHoursAroundNow(): { end: string; start: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  const now = hour * 60 + minute;
  const clock = (minutes: number) => {
    const wrapped = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
  };
  return { end: clock(now + 120), start: clock(now - 120) };
}
