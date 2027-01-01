/** The date and time at this moment in a time zone, as a datetime-local field holds it. */
export function localInputValue(moment: Date, timeZone?: string): string {
  // The Swedish format is ISO-like: 2027-01-31 08:00.
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(moment)
    .replace(" ", "T");
}

export function formatLocalTime(utc: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(utc));
}

/** Shorter, where the day and time are enough: Fri 9:00 AM. */
export function formatDayTime(utc: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(utc))
    .replace(",", "")
    .replace(/ (?=[AP]M)/, "\u00a0");
}

/** A time zone's short name on a date, such as CST. */
export function zoneName(utc: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  }).formatToParts(new Date(utc));
  return parts.find(({ type }) => type === "timeZoneName")?.value ?? timeZone;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatMiles(miles: number): string {
  if (miles > 0 && miles < 1) return "<1 mi";
  return `${Math.round(miles).toLocaleString("en-US")} mi`;
}

/** Rounds down, so a value just under a Risk Level's limit never looks like it. */
export function formatAmount(
  value: number | null,
  unit: string,
  maximumFractionDigits: number,
): string {
  if (value === null) return "Unknown";
  const amount = value.toLocaleString("en-US", {
    maximumFractionDigits,
    roundingMode: "floor",
  });
  return `${amount} ${unit}`;
}

/** The backend shortens its units. */
export function spellOutUnits(text: string): string {
  return text.replace("in/hr", "inches an hour");
}
