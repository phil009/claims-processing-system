/** Kobo (a whole number, as a string) to naira. Uses bigint throughout, so no amount is ever rounded. */
export function formatNaira(kobo: string): string {
  const value = BigInt(kobo);
  const naira = (value / 100n).toLocaleString("en-NG");
  return `₦${naira}.${(value % 100n).toString().padStart(2, "0")}`;
}

/** Basis points to a percentage: 6050 is 60.5%. */
export function formatShare(bps: number): string {
  return `${bps / 100}%`;
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Lagos",
});

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** The two largest units that matter, rounded down: "1 day 2 hours", "25 minutes". */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0)
    return [plural(days, "day"), hours % 24 && plural(hours % 24, "hour")].filter(Boolean).join(" ");
  if (hours > 0) return plural(hours, "hour");
  return minutes > 0 ? plural(minutes, "minute") : "less than a minute";
}
