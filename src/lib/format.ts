import { parseISODate } from "@/lib/dates";

const currencyFormatters = new Map<string, Intl.NumberFormat>();

/** $1,234.56, or $1,235 with `whole` (for estimates) — formatter instances are cached because creating them is slow. */
export function formatCurrency(
  amount: number,
  { currency = "USD", signed = false, whole = false }: { currency?: string; signed?: boolean; whole?: boolean } = {},
) {
  const key = `${currency}:${signed}:${whole}`;
  let fmt = currencyFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      signDisplay: signed ? "exceptZero" : "auto",
      ...(whole ? { maximumFractionDigits: 0 } : {}),
    });
    currencyFormatters.set(key, fmt);
  }
  return fmt.format(amount);
}

const compactFmt = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** $12.4K — for chart axes. */
export function formatCompactCurrency(amount: number) {
  return compactFmt.format(amount);
}

const percentFmt = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 });

export function formatPercent(ratio: number) {
  return percentFmt.format(ratio);
}

const shortDateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const monthYearFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** "Dec 10" */
export function formatShortDate(iso: string) {
  return shortDateFmt.format(parseISODate(iso));
}

/** "Dec" */
export function formatMonth(iso: string) {
  return monthFmt.format(parseISODate(iso));
}

/** "December 2026" */
export function formatMonthYear(iso: string) {
  return monthYearFmt.format(parseISODate(iso));
}

const ACRONYMS: Record<string, string> = { cd: "CD", hsa: "HSA", ira: "IRA", "401k": "401(k)", "403b": "403(b)", "529": "529 plan", roth: "Roth IRA" };

/** Plaid subtypes come lowercase ("money market", "hsa"); make them readable. */
export function formatAccountSubtype(subtype: string) {
  const known = ACRONYMS[subtype.toLowerCase()];
  if (known) return known;
  return subtype.replace(/\b\w/g, (c) => c.toUpperCase());
}

const relativeFmt = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

/** "just now", "5 minutes ago", "yesterday", "3 days ago". */
export function formatRelativeTime(date: Date, now: Date) {
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  if (Math.abs(seconds) < 60) return "just now";
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["minute", 60],
    ["hour", 3600],
    ["day", 86400],
    ["month", 2592000],
  ];
  let unit: Intl.RelativeTimeFormatUnit = "minute";
  let size = 60;
  for (const [u, s] of units) if (Math.abs(seconds) >= s) [unit, size] = [u, s];
  return relativeFmt.format(Math.round(seconds / size), unit);
}

/** "1 card", "3 cards". */
export function plural(count: number, noun: string, pluralNoun = `${noun}s`) {
  return `${count.toLocaleString()} ${count === 1 ? noun : pluralNoun}`;
}

const FREQUENCY_LABELS: Record<string, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Every 2 weeks",
  SEMI_MONTHLY: "Twice a month",
  MONTHLY: "Monthly",
  QUARTERLY: "Every 3 months",
  ANNUALLY: "Yearly",
  UNKNOWN: "Irregular",
};

/** "Every 2 weeks" */
export function formatFrequency(frequency: string) {
  return FREQUENCY_LABELS[frequency] ?? "Irregular";
}

const longDateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Jan 13", or "Jan 13, 2028" when it isn't this year. */
export function formatDateNear(iso: string, today: string) {
  return iso.slice(0, 4) === today.slice(0, 4) ? formatShortDate(iso) : longDateFmt.format(parseISODate(iso));
}

/** 7 → "7 months", 23 → "1 yr 11 mo", 24 → "2 years". */
export function formatDuration(months: number) {
  if (months < 12) return plural(months, "month");
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest === 0 ? plural(years, "year") : `${years} yr ${rest} mo`;
}

const rateFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 6.5 → "6.50%" (interest rates are stored in percent). */
export function formatRate(percent: number) {
  return `${rateFmt.format(percent)}%`;
}

const monthShortYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });

/** "Jan ’26" — month labels on charts that span more than one year. */
export function formatMonthShortYear(iso: string) {
  return monthShortYearFmt.format(parseISODate(iso)).replace(" ", " ’");
}

/** "Nov 30, 2026" */
export function formatLongDate(iso: string) {
  return longDateFmt.format(parseISODate(iso));
}
