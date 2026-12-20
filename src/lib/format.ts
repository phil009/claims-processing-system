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
