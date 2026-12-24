/**
 * The clock a hold is printed in, and how long is left.
 *
 * The hold is twelve hours long and the handover happens in Egypt, so the time is shown in Cairo's
 * own clock rather than the reader's device: two people looking at the same book should read the
 * same hour. The zone is looked up, not assumed, because the offset moves twice a year.
 */
export function holdClock(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Cairo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

/** "3h 20m" in English, "3 س 20 د" in Arabic, and "0m" once the hold is over. */
export function holdLeft(iso: string, locale: string, now: number = Date.now()): string {
  const milliseconds = new Date(iso).getTime() - now;
  if (!Number.isFinite(milliseconds)) return "";

  const totalMinutes = Math.max(0, Math.round(milliseconds / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourWord = locale === "ar" ? "س" : "h";
  const minuteWord = locale === "ar" ? "د" : "m";

  return hours === 0 ? `${minutes}${minuteWord}` : `${hours}${hourWord} ${minutes}${minuteWord}`;
}
